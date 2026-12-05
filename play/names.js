// Starting names for players, adapted from the Team Name Ideas lists
// (https://tsachev.us/projects/team-name-ideas/): big cats, birds, ocean, small but mighty,
// forest and field, fire and sky, and space. Singular, kid-friendly, 14 characters or less.
export const STARTER_NAMES = [
  // Big cats
  'Tiger', 'Lion', 'Panther', 'Jaguar', 'Cheetah', 'Cougar', 'Puma', 'Leopard', 'Lynx', 'Snow Leopard',
  // Birds
  'Eagle', 'Hawk', 'Falcon', 'Osprey', 'Kestrel', 'Raven', 'Owl', 'Condor', 'Heron', 'Kingfisher',
  // Ocean
  'Shark', 'Orca', 'Dolphin', 'Marlin', 'Stingray', 'Manta', 'Barracuda', 'Narwhal', 'Octopus', 'Sea Turtle',
  // Small but mighty
  'Hornet', 'Bee', 'Firefly', 'Dragonfly', 'Scorpion', 'Gecko', 'Hummingbird', 'Ladybug',
  // Forest and field
  'Wolf', 'Fox', 'Bear', 'Grizzly', 'Husky', 'Wolverine', 'Moose', 'Badger', 'Otter', 'Mustang', 'Bison',
  // Fire and sky
  'Dragon', 'Phoenix', 'Firebird', 'Thunderbird', 'Griffin', 'Pegasus', 'Unicorn',
  // Space
  'Comet', 'Meteor', 'Rocket', 'Star', 'Nova', 'Eclipse', 'Aurora', 'Nebula', 'Orbit', 'Galaxy'
];

export function randomStarterName(exclude = []) {
  const avoid = new Set(exclude.map(n => String(n).toLowerCase()));
  const pool = STARTER_NAMES.filter(n => !avoid.has(n.toLowerCase()));
  const list = pool.length ? pool : STARTER_NAMES;
  return list[Math.floor(Math.random() * list.length)];
}
