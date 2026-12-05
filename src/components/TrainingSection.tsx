import { useEffect, useState } from 'react';
import Network from 'lucide-react/dist/esm/icons/network';
import { TRAINING_EPOCHS } from '../constants';
import AlertCircle from 'lucide-react/dist/esm/icons/alert-circle';
import CheckCircle2 from 'lucide-react/dist/esm/icons/check-circle-2';
import { useMLStore } from '../store/useMLStore';
import { Project } from '../types/project';
import { useTranslation } from 'react-i18next';

interface TrainingSectionProps {
  project: Project;
  onTrainingComplete?: () => void;
}

import { announce } from '../announce';

export function TrainingSection({ project, onTrainingComplete }: TrainingSectionProps) {
  const { t } = useTranslation();
  const {
    mobilenet,
    isTraining, 
    isTrained,
    trainingProgress, 
    currentProjectId,
    loadModel, 
    trainModel,
    resetTrainingState 
  } = useMLStore();
  
  // Check if this specific project has been trained
  const isProjectTrained = isTrained && currentProjectId === project.id;
  
  const [error, setError] = useState<string | null>(null);
  const [activeTooltip, setActiveTooltip] = useState<string | null>(null);

  // Close tooltip when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (activeTooltip && !(event.target as Element).closest('.tooltip-trigger')) {
        setActiveTooltip(null);
      }
    };

    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, [activeTooltip]);

  useEffect(() => {
    loadModel();
  }, [loadModel]);

  // Tell screen-reader users how training is going, every 10 rounds of 50.
  const epoch = trainingProgress && currentProjectId === project.id ? trainingProgress.epoch : null;
  useEffect(() => {
    if (epoch === null || !isTraining) return;
    const round = epoch + 1;
    if (round === 1 || round % 10 === 0) announce(t('training.roundOf', { current: round, total: 50 }));
  }, [epoch, isTraining, t]);

  // Reset training state if switching projects
  useEffect(() => {
    if (currentProjectId && currentProjectId !== project.id) {
      resetTrainingState();
    }
  }, [currentProjectId, project.id, resetTrainingState]);

  const handleTrainModel = async () => {
    setError(null);

    // Require at least one image per class
    const emptyClasses = project.classes.filter(c => c.images.length === 0);
    if (emptyClasses.length > 0) {
      setError(t('training.emptyClassesError', { classes: emptyClasses.map(c => c.name).join(', ') }));
      return;
    }

    // Format classes for training
    const trainingClasses = project.classes.map(c => ({
      name: c.name,
      images: c.images.map(img => img.dataUrl)
    }));

    announce(t('training.trainingInProgress'));
    const success = await trainModel(project.id, trainingClasses);
    if (!success) {
      setError(t('training.trainingFailed'));
    } else {
      announce(`${t('training.successTitle')} ${t('training.successBody')}`);
      // Navigate to Model tab after successful training
      if (onTrainingComplete) {
        onTrainingComplete();
      }
    }
  };

  // Check if all requirements are met
  const hasMinimumClasses = project.classes.length >= 2;
  const hasImagesInAllClasses = project.classes.every(c => c.images.length > 0);
  const canTrain = hasMinimumClasses && hasImagesInAllClasses;

  const renderTrainingMetrics = () => {
    // Only show training progress if it's for this specific project
    if (!trainingProgress || currentProjectId !== project.id) return null;
    
    const metrics = trainingProgress;

    const currentEpoch = metrics.epoch;
    const progress = ((currentEpoch + 1) / TRAINING_EPOCHS) * 100;


    return (
      <div className="mt-6 mb-8 space-y-6">
        {/* Progress Bar and Metrics */}
        <div className="space-y-4">
          <div className="flex justify-between text-sm text-gray-600">
            <span>{t('training.roundsOfTraining')}</span>
            <span>{t('training.roundOf', { current: currentEpoch + 1, total: TRAINING_EPOCHS })}</span>
          </div>
          <div className="w-full bg-gray-200 rounded-full h-2">
            <div 
              className="bg-primary h-2 rounded-full transition-all duration-300" 
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      </div>
    );
  };

  if (!mobilenet) {
    return (
      <div className="bg-white rounded-lg shadow-sm p-8">
        <div className="max-w-md mx-auto text-center">
          <div className="motion-safe:animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
          <p className="text-gray-600">{t('training.loading')}</p>
        </div>
      </div>
    );
  }

  if (isProjectTrained) {
    return (
      <div className="space-y-6">
        <div className="bg-white rounded-lg shadow-sm p-8">
          <div className="max-w-md mx-auto">
            <div className="text-center">
              <CheckCircle2 size={48} className="mx-auto text-green-600 mb-4" />
              <h2 className="text-xl font-semibold mb-2">{t('training.successTitle')}</h2>
              <p className="text-gray-600 mb-6">
                {t('training.successBody')}
              </p>
            </div>

            {renderTrainingMetrics()}

            {(!canTrain || error) && (
              <div className="mb-6 p-4 bg-red-50 rounded-lg flex items-start gap-3">
                <AlertCircle className="text-red-600 shrink-0 mt-0.5" size={20} />
                <div className="text-red-600 text-sm text-start">
                  {!hasMinimumClasses && (
                    <p className="mb-1">{t('training.need2Groups')}</p>
                  )}
                  {!hasImagesInAllClasses && !error && (
                    <p className="mb-1">{t('training.needImagesAll')}</p>
                  )}
                  {error && <p>{error}</p>}
                </div>
              </div>
            )}

            <button
              onClick={handleTrainModel}
              disabled={!canTrain}
              className={`w-full border-2 border-primary text-primary px-6 py-3 rounded-lg transition-colors ${
                canTrain 
                  ? 'hover:bg-primary/10' 
                  : 'opacity-50 cursor-not-allowed border-gray-300 text-gray-500'
              }`}
            >
              {t('training.retrainModel')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-lg shadow-sm p-8">
      <div className="max-w-md mx-auto">
        <div className="text-center mb-6">
          <Network size={48} className="mx-auto text-primary mb-4" />
          <h2 className="text-xl font-semibold mb-2">{t('training.trainTitle')}</h2>
          <p className="text-gray-600">
            {t('training.trainBody')}
          </p>
        </div>

        {(!canTrain || error) && (
          <div className="mb-6 p-4 bg-red-50 rounded-lg flex items-start gap-3">
            <AlertCircle className="text-red-600 shrink-0 mt-0.5" size={20} />
            <div className="text-red-600 text-sm text-start">
              {!hasMinimumClasses && (
                <p className="mb-1">Need at least 2 groups to train the model.</p>
              )}
              {hasMinimumClasses && !hasImagesInAllClasses && (
                <p className="mb-1">{t('training.needImagesAll')}</p>
              )}
              {error && <p>{error}</p>}
            </div>
          </div>
        )}

        <button
          onClick={handleTrainModel}
          disabled={!canTrain || isTraining}
          className={`w-full bg-primary text-white px-6 py-3 rounded-lg transition-colors ${
            canTrain && !isTraining
              ? 'hover:bg-primary-dark' 
              : 'opacity-50 cursor-not-allowed'
          }`}
        >
          {isTraining ? t('training.trainingInProgress') : t('training.trainModel')}
        </button>

        {renderTrainingMetrics()}
      </div>
    </div>
  );
}