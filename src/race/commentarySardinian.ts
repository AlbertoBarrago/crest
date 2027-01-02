import type { Gap, Language, Place } from "./commentaryLanguage";

/**
 * Campidanese, in the spelling of the norm for it (tz, x, c before a and u, the accent written
 * where it is not on the last syllable but one). Nobody here is said to be a man or a woman:
 * places are "in primu logu", and what has happened is told in the present or with "ai".
 */
const PLACE_WORDS: Record<Place, string> = {
  1: "primu logu",
  2: "segundu logu",
  3: "su de tres",
  4: "su de cuàturu",
  5: "su de cincu",
  6: "su de ses",
};

const GAP_WORDS: Record<Gap, string> = {
  1: "unu dècimu",
  2: "duus dècimus",
  3: "tres dècimus",
  4: "cuàturu dècimus",
  5: "mesu segundu",
  6: "ses dècimus",
  7: "seti dècimus",
  8: "otu dècimus",
  9: "noi dècimus",
  10: "unu segundu",
  15: "unu segundu e mesu",
  20: "duus segundus",
  25: "duus segundus e mesu",
  30: "tres segundus",
  40: "cuàturu segundus",
  50: "cincu segundus",
  60: "ses segundus",
  70: "seti segundus",
  80: "otu segundus",
  90: "noi segundus",
  100: "dexi segundus",
  far: "prus de dexi segundus",
};

const nth = (place: Place): string => PLACE_WORDS[place];
const time = (gap: Gap): string => GAP_WORDS[gap];

export const SARDINIAN: Language = {
  tag: "sc",
  // There is hardly a voice for it anywhere. An Italian one comes close, with the help below.
  voices: ["sc", "sro", "it"],
  readings: {
    atentzioni: "atenzioni",
    cuàturu: "quàturu",
    cumentzada: "cumenzada",
    cumentzat: "cumenzat",
    dda: "da",
    dexi: "degi",
    luxis: "lugis",
    // Before a vowel, as in "nc'est".
    nc: "nci",
  },
  lines: {
    gridFirst: [() => "Partis in primu logu.", () => "Ananti tuu no nc'est nemus."],
    gridMiddle: [({ place }) => `Partis in ${nth(place)}.`, ({ place }) => `Ses in ${nth(place)}, e imoi si partit.`],
    gridLast: [() => "Partis in s'ùrtimu logu.", () => "Totus funt ananti tuu, po imoi."],
    start: [() => "Luxis studadas, si partit!", () => "Sa cursa est cumentzada!", () => "Forza, si partit!"],
    opening: [
      ({ place, leader }) => `${leader} est in primu logu, e tui ses in ${nth(place)}.`,
      ({ place, leader }) => `Ananti de totus nc'est ${leader}. Tui ses in ${nth(place)}.`,
    ],
    openingLead: [
      ({ name }) => `Bella partida! Ses in primu logu, e ${name} est avatu tuu.`,
      ({ name }) => `Ses ananti de totus, e ${name} ti sighit.`,
    ],
    takesLead: [
      ({ name }) => `Passas a ${name}, e ses in primu logu!`,
      ({ name }) => `Su primu logu est su tuu! As passau a ${name}!`,
    ],
    gains: [
      ({ name, place }) => `Passas a ${name}! Ses in ${nth(place)}.`,
      ({ name, place }) => `As passau a ${name}, e imoi ses in ${nth(place)}.`,
      ({ name, place }) => `Imoi ${name} est avatu tuu, e ses in ${nth(place)}.`,
    ],
    gainsMany: [
      ({ place }) => `Ndi passas prus de unu! Ses in ${nth(place)}.`,
      ({ place }) => `Ses passendi a totus! Imoi ses in ${nth(place)}.`,
    ],
    losesLead: [
      ({ name }) => `${name} ti passat, e pigat su primu logu!`,
      ({ name }) => `Perdis su primu logu: imoi nc'est ${name}.`,
    ],
    loses: [
      ({ name, place }) => `${name} ti passat. Ses in ${nth(place)}.`,
      ({ name, place }) => `Perdis unu logu: ${name} est ananti tuu, e ses in ${nth(place)}.`,
    ],
    losesMany: [
      ({ place }) => `T'ant passau in medas! Ses in ${nth(place)}.`,
      ({ place }) => `Perdis prus de unu logu: imoi ses in ${nth(place)}.`,
    ],
    leadChange: [
      ({ name, other }) => `${name} passat a ${other}, e imoi est in primu logu!`,
      ({ name, other }) => `${name} pigat su primu logu a ${other}!`,
    ],
    overtake: [
      ({ name, other, place }) => `${name} passat a ${other}, e est in ${nth(place)}.`,
      ({ name, other }) => `${other} perdit unu logu: ${name} est ananti.`,
    ],
    attack: [
      ({ name, gap }) => `Ses acanta meda de ${name}, a ${time(gap)}.`,
      ({ name }) => `${name} est innoi, ananti tuu.`,
      ({ name, gap }) => `Forza! ${name} est sceti a ${time(gap)}.`,
    ],
    closing: [
      ({ name, gap }) => `Ti ses acostendi a ${name}: imoi est a ${time(gap)}.`,
      ({ name, gap }) => `Forza! ${name} est prus acanta, a ${time(gap)}.`,
    ],
    dropping: [
      ({ name, gap }) => `${name} si nd'andat: imoi est a ${time(gap)}.`,
      ({ name, gap }) => `${name} est prus atesu, a ${time(gap)}.`,
    ],
    gapAhead: [
      ({ name, gap }) => `Ananti tuu nc'est ${name}, a ${time(gap)}.`,
      ({ name, gap }) => `De tui a ${name}: ${time(gap)}.`,
    ],
    pressure: [
      ({ name, gap }) => `Atentzioni: ${name} est a ${time(gap)} de tui.`,
      ({ name }) => `${name} ti bolit passai!`,
      ({ name }) => `${name} est avatu tuu, acanta meda.`,
    ],
    gapBehind: [
      ({ name, gap }) => `Avatu tuu nc'est ${name}, a ${time(gap)}.`,
      ({ name, gap }) => `${name} ti sighit, a ${time(gap)}.`,
    ],
    leadGap: [
      ({ name, gap }) => `Ses in primu logu, e ${name} est a ${time(gap)}.`,
      ({ name, gap }) => `Ananti tuu no nc'est nemus. ${name} ti sighit, a ${time(gap)}.`,
    ],
    leadFight: [
      ({ name, other }) => `Ananti de totus, ${other} bolit passai a ${name}.`,
      ({ name, other }) => `${name} e ${other} currint po su primu logu.`,
    ],
    leaderGap: [
      ({ name, other, gap }) => `${name} est in primu logu, e ${other} est a ${time(gap)}.`,
      ({ name, other, gap }) => `Ananti de totus nc'est ${name}. ${other} sighit, a ${time(gap)}.`,
    ],
    lastChance: [
      ({ name }) => `Imoi o mai prus: passa a ${name}!`,
      ({ name }) => `Abarrat pagu! ${name} est innoi, ananti tuu.`,
    ],
    lastDefence: [
      ({ name }) => `Aguanta! ${name} ti bolit passai.`,
      ({ name }) => `Abarra ananti! ${name} est avatu tuu.`,
    ],
    crash: [() => "Ahi, ita corpu!", () => "Corpu mannu!", () => "Ita corpu malu!"],
    crashOther: [({ name }) => `Corpu mannu po ${name}!`, ({ name }) => `${name} at pigau unu corpu!`],
    gone: [({ name }) => `${name} at lassau sa cursa.`, ({ name }) => `${name} no est prus in cursa.`],
    newLap: [
      ({ place, leader }) => `Àteru giru: ${leader} est in primu logu, tui in ${nth(place)}.`,
      ({ place, leader }) => `Cumentzat un'àteru giru. Ses in ${nth(place)}, e ${leader} ananti de totus.`,
    ],
    newLapLead: [() => "Àteru giru, e ses ancora in primu logu.", () => "Ses ancora ananti de totus!"],
    lastLap: [
      ({ place }) => `Ùrtimu giru! Ses in ${nth(place)}.`,
      ({ place }) => `Abarrat unu giru, e ses in ${nth(place)}.`,
    ],
    lastLapLead: [() => "Ùrtimu giru, e ses in primu logu!", () => "Abarrat unu giru, e ses ananti de totus!"],
    fastestLap: [() => "Su giru prus lestru est su tuu!", () => "Nemus at fatu unu giru prus lestru de su tuu!"],
    fastestLapOther: [({ name }) => `${name} at fatu su giru prus lestru.`, ({ name }) => `Su giru prus lestru est de ${name}.`],
    winner: [({ name }) => `${name} bincit sa cursa!`, ({ name }) => `Sa cursa dda bincit ${name}!`],
    wins: [() => "As bintu! Ita cursa!", () => "Primu logu! As bintu sa cursa!", () => "Bincis tui!"],
    podium: [
      ({ place, winner }) => `Acabas in ${nth(place)}, e ${winner} bincit.`,
      ({ place, winner }) => `Ses in su pòdiu, in ${nth(place)}! Bincit ${winner}.`,
    ],
    finishes: [
      ({ place }) => `Acabas in ${nth(place)}.`,
      ({ place }) => `Sa cursa tua acabat innoi, in ${nth(place)}.`,
    ],
    finishesLast: [
      ({ winner }) => `Arribas in s'ùrtimu logu. Bincit ${winner}.`,
      ({ winner }) => `Ùrtimu logu, ma as acabau sa cursa. Bincit ${winner}.`,
    ],
    topThree: [
      ({ first, second, third }) => `Is primus tres: ${first}, ${second} e ${third}.`,
      ({ first, second, third }) => `${first} in primu logu, e avatu ${second} e ${third}.`,
    ],
    behindWinner: [
      ({ second, third }) => `Avatu tuu nci funt ${second} e ${third}.`,
      ({ second, third }) => `${second} est in segundu logu, ${third} in su de tres.`,
    ],
    newBest: [() => "Custu est su mellus giru tuu!", () => "Mai as fatu unu giru aici lestru!"],
  },
};
