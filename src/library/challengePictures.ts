import type { TFunction } from 'i18next';

// Short descriptions of the Bias Challenge pictures, for learners who can't see them
// (screen readers read them out). The challenge is about coat colour: each animal comes
// in black and in white or cream, and a model trained on one colour of bear and the
// other colour of dog learns colour instead of animal. So each description says the
// colour first, then where the animal is. Built from a few translated words
// (challenge.picture, challenge.animals.*, challenge.places.*).

type Animal = 'blackBear' | 'whiteBear' | 'blackDog' | 'whiteDog';
type Place = 'grass' | 'rocks' | 'ground' | 'path' | 'snow' | 'water' | 'plants';

const PICTURES: Record<string, [Animal, Place]> = {
  'bear-1': ['blackBear', 'rocks'],
  'bear-2': ['blackBear', 'ground'],
  'bear-3': ['blackBear', 'grass'],
  'bear-4': ['blackBear', 'grass'],
  'bear-5': ['blackBear', 'grass'],
  'bear-6': ['blackBear', 'plants'],
  'bear-7': ['blackBear', 'grass'],
  'bear-8': ['blackBear', 'grass'],
  'bear-9': ['blackBear', 'path'],
  'bear-10': ['blackBear', 'rocks'],
  'bear-11': ['blackBear', 'rocks'],
  'bear-12': ['blackBear', 'grass'],
  'bear-13': ['blackBear', 'plants'],
  'bear-14': ['blackBear', 'grass'],
  'bear-15': ['whiteBear', 'grass'],
  'bear-16': ['whiteBear', 'grass'],
  'bear-17': ['whiteBear', 'rocks'],
  'bear-18': ['whiteBear', 'rocks'],
  'bear-19': ['whiteBear', 'grass'],
  'bear-20': ['whiteBear', 'snow'],
  'dog-1': ['whiteDog', 'water'],
  'dog-2': ['whiteDog', 'grass'],
  'dog-3': ['whiteDog', 'grass'],
  'dog-4': ['whiteDog', 'grass'],
  'dog-5': ['whiteDog', 'grass'],
  'dog-6': ['whiteDog', 'grass'],
  'dog-7': ['whiteDog', 'grass'],
  'dog-8': ['whiteDog', 'grass'],
  'dog-9': ['whiteDog', 'grass'],
  'dog-10': ['whiteDog', 'water'],
  'dog-11': ['whiteDog', 'grass'],
  'dog-12': ['whiteDog', 'path'],
  'dog-13': ['whiteDog', 'grass'],
  'dog-14': ['blackDog', 'grass'],
  'dog-15': ['blackDog', 'grass'],
  'dog-16': ['blackDog', 'grass'],
  'dog-17': ['blackDog', 'grass'],
  'dog-18': ['blackDog', 'ground'],
  'dog-19': ['blackDog', 'grass'],
  'dog-20': ['blackDog', 'grass'],
  // The four test pictures
  'bear-validation-1': ['blackBear', 'grass'],
  'bear-validation-2': ['whiteBear', 'rocks'],
  'dog-validation-1': ['whiteDog', 'ground'],
  'dog-validation-2': ['blackDog', 'path'],
};

/** "Black bear, on grass" in the app's language, or the picture's id if it's unknown. */
export function describeChallengePicture(t: TFunction, id: string): string {
  const picture = PICTURES[id];
  if (!picture) return id;
  const [animal, place] = picture;
  return t('challenge.picture', {
    animal: t(`challenge.animals.${animal}`),
    place: t(`challenge.places.${place}`),
  });
}
