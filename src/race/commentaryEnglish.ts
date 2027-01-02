import type { Gap, Language, Place } from "./commentaryLanguage";

const ORDINALS: Record<Place, string> = { 1: "first", 2: "second", 3: "third", 4: "fourth", 5: "fifth", 6: "sixth" };

const GAP_WORDS: Record<Gap, string> = {
  1: "a tenth of a second",
  2: "two tenths",
  3: "three tenths",
  4: "four tenths",
  5: "half a second",
  6: "six tenths",
  7: "seven tenths",
  8: "eight tenths",
  9: "nine tenths",
  10: "one second",
  15: "a second and a half",
  20: "two seconds",
  25: "two and a half seconds",
  30: "three seconds",
  40: "four seconds",
  50: "five seconds",
  60: "six seconds",
  70: "seven seconds",
  80: "eight seconds",
  90: "nine seconds",
  100: "ten seconds",
  far: "more than ten seconds",
};

const nth = (place: Place): string => ORDINALS[place];
const time = (gap: Gap): string => GAP_WORDS[gap];

export const ENGLISH: Language = {
  tag: "en",
  voices: ["en"],
  lines: {
    gridFirst: [() => "You start from pole position.", () => "Pole is yours. Make it count.", () => "Front of the grid for you."],
    gridMiddle: [({ place }) => `You line up ${nth(place)}.`, ({ place }) => `You start ${nth(place)} on the grid.`],
    gridLast: [() => "You start from the back today.", () => "Last on the grid. Only one way to go.", () => "Everyone is ahead of you. For now."],
    start: [() => "Lights out, and away they go!", () => "And the race is on!", () => "They are off!"],
    opening: [
      ({ place, leader }) => `${leader} leads the way, and you are ${nth(place)}.`,
      ({ place, leader }) => `It settles down with ${leader} in front and you in ${nth(place)}.`,
      ({ place, leader }) => `First order of the day: ${leader} at the head, you ${nth(place)}.`,
    ],
    openingLead: [
      ({ name }) => `What a getaway! You lead, with ${name} chasing.`,
      ({ name }) => `You are in front early on, ${name} is second.`,
    ],
    takesLead: [
      ({ name }) => `You are past ${name}, and you lead the race!`,
      ({ name }) => `There it is! You take the lead from ${name}!`,
      ({ name }) => `${name} is beaten, and the road ahead of you is clear!`,
    ],
    gains: [
      ({ name, place }) => `You get past ${name}! That makes you ${nth(place)}.`,
      ({ name, place }) => `${name} has to give way, and you are ${nth(place)}.`,
      ({ name, place }) => `Lovely move on ${name}, up to ${nth(place)}.`,
      ({ name, place }) => `Up to ${nth(place)}! ${name} could not hold you.`,
      ({ name, place }) => `That is ${name} dealt with. You are ${nth(place)} now.`,
    ],
    gainsMany: [
      ({ place }) => `Several places in one go! You are ${nth(place)}.`,
      ({ place }) => `You are carving through them, already ${nth(place)}!`,
    ],
    losesLead: [
      ({ name }) => `${name} gets by, and the lead is gone.`,
      ({ name }) => `You lose the lead to ${name}!`,
      ({ name }) => `New leader: ${name}. You have to answer that.`,
    ],
    loses: [
      ({ name, place }) => `${name} comes through. You drop to ${nth(place)}.`,
      ({ name, place }) => `You lose out to ${name}, and you are ${nth(place)}.`,
      ({ name, place }) => `Back to ${nth(place)}, as ${name} finds a way past.`,
    ],
    losesMany: [
      ({ place }) => `That was costly. You are down to ${nth(place)}.`,
      ({ place }) => `They stream past, and you fall to ${nth(place)}.`,
    ],
    leadChange: [
      ({ name, other }) => `Change at the front! ${name} passes ${other}.`,
      ({ name, other }) => `${name} has taken the lead from ${other}!`,
      ({ name, other }) => `${other} is no longer leading: ${name} is.`,
    ],
    overtake: [
      ({ name, other, place }) => `${name} passes ${other} for ${nth(place)}.`,
      ({ name, other, place }) => `Elsewhere, ${name} takes ${nth(place)} from ${other}.`,
      ({ name, other }) => `${other} loses a place to ${name}.`,
    ],
    attack: [
      ({ name, gap }) => `You are all over ${name}, only ${time(gap)} in it.`,
      ({ name }) => `${name} must be watching those mirrors. You are right there.`,
      ({ name, gap }) => `Just ${time(gap)} to ${name}. Pick your moment.`,
      ({ name }) => `You have ${name} in your sights.`,
    ],
    closing: [
      ({ name, gap }) => `You are reeling in ${name}: ${time(gap)} now.`,
      ({ name, gap }) => `The gap to ${name} is shrinking, down to ${time(gap)}.`,
      ({ name, gap }) => `Good pace, this. ${name} is ${time(gap)} away and getting closer.`,
    ],
    dropping: [
      ({ name, gap }) => `${name} is edging away, ${time(gap)} ahead.`,
      ({ name, gap }) => `You are losing touch with ${name}. The gap is ${time(gap)}.`,
    ],
    gapAhead: [
      ({ name, gap }) => `${name} is next on the road, ${time(gap)} ahead.`,
      ({ name, gap }) => `Between you and ${name}: ${time(gap)}.`,
      ({ name, gap }) => `You need to find ${time(gap)} to catch ${name}.`,
    ],
    pressure: [
      ({ name, gap }) => `${name} is ${time(gap)} behind you. Careful.`,
      ({ name }) => `${name} is looking for a way past you.`,
      ({ name }) => `No room for mistakes, with ${name} on your tail.`,
      ({ name, gap }) => `Here comes ${name}, within ${time(gap)}.`,
    ],
    gapBehind: [
      ({ name, gap }) => `Behind you, ${name} is ${time(gap)} back.`,
      ({ name, gap }) => `You have ${time(gap)} in hand over ${name}.`,
    ],
    leadGap: [
      ({ name, gap }) => `You lead ${name} by ${time(gap)}.`,
      ({ name, gap }) => `Clear road ahead, and ${name} is ${time(gap)} behind.`,
      ({ name, gap }) => `${name} is the nearest challenger, ${time(gap)} back.`,
    ],
    leadFight: [
      ({ name, other }) => `At the front, ${other} is pushing ${name} hard.`,
      ({ name, other }) => `Nothing between ${name} and ${other} in the fight for the lead.`,
    ],
    leaderGap: [
      ({ name, other, gap }) => `Up front ${name} has ${time(gap)} over ${other}.`,
      ({ name, other, gap }) => `${name} still leads, with ${other} ${time(gap)} behind.`,
    ],
    lastChance: [
      ({ name }) => `It is now or never against ${name}!`,
      ({ name }) => `A few corners left to catch ${name}!`,
    ],
    lastDefence: [
      ({ name }) => `Hold on! ${name} wants that place before the line.`,
      ({ name }) => `${name} is still there. Keep it tidy to the flag.`,
    ],
    crash: [
      () => "Ouch! That was a big hit.",
      () => "Contact! That will leave a mark.",
      () => "Heavy impact! Get it pointing the right way.",
      () => "Oh, that hurt!",
    ],
    crashOther: [
      ({ name }) => `Trouble for ${name}, that was a hard knock!`,
      ({ name }) => `${name} has hit something!`,
      ({ name }) => `Big bump for ${name}!`,
    ],
    gone: [({ name }) => `${name} is out of the race.`, ({ name }) => `We have lost ${name}. One car fewer.`],
    newLap: [
      ({ place, leader }) => `Another lap begins: ${leader} leads, you are ${nth(place)}.`,
      ({ place, leader }) => `Across the line, you are ${nth(place)} and ${leader} is the one to catch.`,
    ],
    newLapLead: [() => "You lead them over the line for another lap.", () => "Another lap, and it is still your race."],
    lastLap: [
      ({ place }) => `Last lap! You are ${nth(place)}.`,
      ({ place }) => `One lap to go, and you hold ${nth(place)}.`,
      ({ place }) => `This is the final lap, with you in ${nth(place)}.`,
    ],
    lastLapLead: [() => "Last lap, and you are leading!", () => "One more lap like that and you win this."],
    fastestLap: [() => "That is the fastest lap of the race, and it is yours!", () => "Nobody has gone quicker: fastest lap to you!"],
    fastestLapOther: [({ name }) => `${name} has just set the fastest lap.`, ({ name }) => `Fastest lap of the race for ${name}.`],
    winner: [({ name }) => `${name} wins the race!`, ({ name }) => `The flag is out, and ${name} takes the victory!`],
    wins: [
      () => "You win! What a drive!",
      () => "First across the line! The race is yours!",
      () => "That is the flag, and that is your victory!",
    ],
    podium: [
      ({ place, winner }) => `You are ${nth(place)} at the flag, and ${winner} wins. Fine drive.`,
      ({ place, winner }) => `On the podium! You finish ${nth(place)}, and ${winner} wins.`,
    ],
    finishes: [
      ({ place }) => `You come home ${nth(place)}.`,
      ({ place }) => `That is the flag, and ${nth(place)} place for you.`,
      ({ place }) => `Your race ends here, in ${nth(place)}.`,
    ],
    finishesLast: [
      ({ winner }) => `You bring it home at the back. ${winner} is the winner.`,
      ({ winner }) => `Last today, but you made the flag. ${winner} wins.`,
    ],
    topThree: [
      ({ first, second, third }) => `Your top three: ${first}, ${second} and ${third}.`,
      ({ first, second, third }) => `${first} on the top step, then ${second} and ${third}.`,
    ],
    behindWinner: [
      ({ second, third }) => `${second} is second behind you, and ${third} third.`,
      ({ second, third }) => `${second} and ${third} join you on the podium.`,
    ],
    newBest: [() => "New best lap!", () => "That is your quickest lap yet!", () => "You have beaten your best time!"],
  },
};
