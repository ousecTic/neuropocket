import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { MobileNet, Classifier } from '../ml/engine';

// TensorFlow.js and the model code are loaded the first time they're needed (App
// starts loading the model once the first screen is up), so they don't hold up
// the app's first screen.
let enginePromise: Promise<typeof import('../ml/engine')> | null = null;
const loadEngine = () => (enginePromise ??= import('../ml/engine'));

// Simple hash function for image change detection
// Compatible with old browsers (ES3+)
function quickHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return hash.toString(36);
}

interface TrainingSnapshot {
  classNames: string[];
  imageCounts: number[];
  totalImages: number;
  imageHashes: string[]; // Hashes of all image data URLs
}

interface MLState {
  mobilenet: MobileNet | null;
  // Set when loading the model failed, so whatever waits for it can stop waiting.
  modelLoadFailed: boolean;
  model: Classifier | null;
  classNames: string[];
  isTraining: boolean;
  isTrained: boolean;
  trainingProgress: {
    epoch: number;
    loss: number;
    accuracy: number;
  } | null;
  currentProjectId: string | null;
  trainingSnapshot: TrainingSnapshot | null;
}

interface MLActions {
  loadModel: () => Promise<boolean>;
  trainModel: (projectId: string, classes: { name: string; images: string[] }[]) => Promise<boolean>;
  predict: (imageData: string) => Promise<{ className: string; probability: number } | null>;
  resetTrainingState: () => void;
  dispose: () => void;
  hasDataChanged: (classes: { name: string; images: string[] }[]) => boolean;
}

type MLStore = MLState & MLActions;

// Shared by every caller while the model is loading, so it only loads once.
let modelLoading: Promise<MobileNet> | null = null;

export const useMLStore = create<MLStore>()(
  persist(
    (set, get) => ({
      mobilenet: null,
      modelLoadFailed: false,
      model: null,
      classNames: [],
      isTraining: false,
      isTrained: false,
      trainingProgress: null,
      currentProjectId: null,
      trainingSnapshot: null,

      loadModel: async () => {
        if (get().mobilenet) return true;

        try {
          if (!modelLoading) {
            modelLoading = loadEngine()
              .then((engine) => engine.loadMobileNet())
              .finally(() => { modelLoading = null; });
          }
          const mobilenet = await modelLoading;
          if (!get().mobilenet) set({ mobilenet, modelLoadFailed: false });
          return true;
        } catch (error) {
          console.error('Error loading MobileNet:', error);
          set({ modelLoadFailed: true });
          return false;
        }
      },

      trainModel: async (projectId, classes) => {
        const { mobilenet, isTraining, model } = get();
        if (isTraining || !mobilenet) return false;

        // Validate input data
        if (!classes || classes.length < 2) {
          console.error('Need at least 2 classes for training');
          return false;
        }
        for (const classData of classes) {
          if (!classData.images || classData.images.length === 0) {
            console.error(`No images provided for class ${classData.name}`);
            return false;
          }
        }

        console.log('Starting training with classes:', classes.map(c => ({ name: c.name, imageCount: c.images.length })));
        set({
          isTraining: true,
          trainingProgress: null,
          currentProjectId: projectId,
          isTrained: false
        });

        try {
          const engine = await loadEngine();
          // Dispose previous model if exists
          if (model) {
            engine.disposeClassifier(model);
            set({ model: null });
          }

          const newModel = await engine.trainClassifier(mobilenet, classes, (progress) => {
            set({ trainingProgress: progress });
          });
          if (!newModel) {
            console.error('Failed to prepare training data');
            set({ isTraining: false });
            return false;
          }
          console.log('Training completed successfully');

          const totalImages = classes.reduce((sum, c) => sum + c.images.length, 0);
          const snapshot: TrainingSnapshot = {
            classNames: classes.map(c => c.name),
            imageCounts: classes.map(c => c.images.length),
            totalImages,
            imageHashes: classes.reduce((acc, c) => [...acc, ...c.images.map(img => quickHash(img))], [] as string[]).sort()
          };

          set({
            model: newModel,
            classNames: classes.map(c => c.name),
            isTrained: true,
            isTraining: false,
            trainingSnapshot: snapshot
          });
          return true;
        } catch (error) {
          console.error('Error during training:', error);
          set({ isTraining: false });
          return false;
        }
      },

      predict: async (imageData) => {
        const { mobilenet, model, classNames, isTrained } = get();
        if (!mobilenet || !model || !isTrained || classNames.length === 0) return null;

        try {
          const engine = await loadEngine();
          const result = await engine.classify(mobilenet, model, imageData);
          if (!result) return null;

          let classIndex = 0;
          for (let i = 1; i < result.length; i++) if (result[i] > result[classIndex]) classIndex = i;

          return {
            className: classNames[classIndex],
            probability: result[classIndex]
          };
        } catch (error) {
          console.error('Error making prediction:', error);
          return null;
        }
      },

      resetTrainingState: () => {
        const { model } = get();
        if (model) {
          model.dispose();
        }
        set({
          model: null,
          classNames: [],
          isTraining: false,
          isTrained: false,
          trainingProgress: null,
          currentProjectId: null,
          trainingSnapshot: null
        });
      },

      hasDataChanged: (classes) => {
        const { trainingSnapshot, currentProjectId } = get();

        // If no snapshot exists, data hasn't "changed" - it's just not trained
        if (!trainingSnapshot || !currentProjectId) return false;

        // Check if number of classes changed
        if (classes.length !== trainingSnapshot.classNames.length) return true;

        // Check if class names changed
        const currentClassNames = classes.map(c => c.name).sort();
        const snapshotClassNames = [...trainingSnapshot.classNames].sort();
        if (JSON.stringify(currentClassNames) !== JSON.stringify(snapshotClassNames)) return true;

        // Check if image counts changed for any class
        const currentImageCounts = classes.map(c => c.images.length);
        const totalCurrentImages = currentImageCounts.reduce((sum, count) => sum + count, 0);

        if (totalCurrentImages !== trainingSnapshot.totalImages) return true;

        // Check individual class image counts (match by name)
        for (let i = 0; i < classes.length; i++) {
          const className = classes[i].name;
          const snapshotIndex = trainingSnapshot.classNames.indexOf(className);
          if (snapshotIndex === -1) return true; // Class not in snapshot
          if (classes[i].images.length !== trainingSnapshot.imageCounts[snapshotIndex]) return true;
        }

        // Check if actual image content changed by comparing hashes
        const currentHashes = classes.reduce((acc, c) => [...acc, ...c.images.map(img => quickHash(img))], [] as string[]).sort();
        const snapshotHashes = trainingSnapshot.imageHashes || []; // Fallback for old snapshots
        if (JSON.stringify(currentHashes) !== JSON.stringify(snapshotHashes)) return true;

        return false;
      },

      dispose: () => {
        const { model } = get();
        if (model) {
          model.dispose();
        }
        set({
          model: null,
          classNames: []
        });
      }
    }),
    {
      name: 'ml-store',
      partialize: (state) => ({
        currentProjectId: state.currentProjectId
      }),
      storage: {
        getItem: (name) => {
          try {
            const value = localStorage.getItem(name);
            return value ? JSON.parse(value) : null;
          } catch {
            return null;
          }
        },
        setItem: (name, value) => {
          try {
            localStorage.setItem(name, JSON.stringify(value));
          } catch (error) {
            if (error instanceof Error && error.name === 'QuotaExceededError') {
              localStorage.removeItem(name);
              console.warn('Storage quota exceeded. ML store data has been cleared.');
            }
          }
        },
        removeItem: (name) => localStorage.removeItem(name)
      }
    }
  )
);
