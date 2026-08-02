import { normalizeText } from './domain'

export const WORD_BANK = [
  'airplane', 'alarm clock', 'anchor', 'apple', 'backpack', 'balloon', 'banana', 'beach', 'bicycle', 'bird',
  'birthday cake', 'boat', 'book', 'boot', 'bridge', 'broom', 'butterfly', 'cactus', 'camera', 'campfire',
  'candle', 'car', 'castle', 'cat', 'chair', 'cloud', 'coffee cup', 'compass', 'crown', 'dog',
  'dolphin', 'door', 'dragon', 'drum', 'duck', 'elephant', 'envelope', 'eyeglasses', 'feather', 'fire truck',
  'fish', 'flower', 'football', 'fork', 'frog', 'guitar', 'hamburger', 'hammer', 'hat', 'heart',
  'helicopter', 'horse', 'house', 'ice cream', 'island', 'jellyfish', 'key', 'kite', 'ladder', 'lamp',
  'leaf', 'lighthouse', 'lion', 'mailbox', 'moon', 'mountain', 'mushroom', 'octopus', 'paintbrush', 'palm tree',
  'panda', 'paper plane', 'penguin', 'piano', 'pizza', 'planet', 'rainbow', 'robot', 'rocket', 'sailboat',
  'sandcastle', 'scissors', 'shark', 'shoe', 'snowman', 'spider', 'spoon', 'star', 'strawberry', 'sun',
  'sunglasses', 'tent', 'toothbrush', 'train', 'tree', 'trophy', 'turtle', 'umbrella', 'volcano', 'watch',
  'watermelon', 'whale', 'windmill', 'wizard', 'zebra', 'basket', 'bee', 'bell', 'bench', 'cookie',
  'crab', 'diamond', 'donut', 'gift', 'globe', 'grapes', 'ice cube', 'ladybug', 'microphone', 'parachute',
  'pirate ship', 'popcorn', 'popsicle', 'rain cloud', 'roller skate', 'seahorse', 'snail', 'snowflake', 'teapot', 'treasure chest'
] as const

export const sampleWordOptions = (
  usedWords: readonly string[],
  randomIndex: (maximum: number) => number
): [string, string, string] => {
  const used = new Set(usedWords)
  let pool = WORD_BANK.filter((word) => !used.has(normalizeText(word)))
  if (pool.length < 3) pool = [...WORD_BANK]
  const selected: string[] = []
  while (selected.length < 3) {
    const index = Math.abs(randomIndex(pool.length)) % pool.length
    const [word] = pool.splice(index, 1)
    if (word) selected.push(word)
  }
  return selected as [string, string, string]
}
