const phosphor = {
  gameController: 0xe26e,
  chatTeardropDots: 0xe176,
  caretLeft: 0xe138,
  caretRight: 0xe13a,
  arrowRight: 0xe06c,
  paperPlaneTilt: 0xe398,
  pencilSimple: 0xe3b4,
  arrowUp: 0xe08e,
  arrowLeft: 0xe058,
  treeStructure: 0xe67c,
  imageSquare: 0xe2cc,
  lockKey: 0xe2fe,
  arrowsOutSimple: 0xe0a6,
  crosshairSimple: 0xe1d8,
  sparkle: 0xe6a2,
  play: 0xe3d0,
} as const;

const material = {
  headphones_rounded: 0xf7da,
  open_in_full_rounded: 0xf0032,
  login: 0xe3b2,
  lock_outline: 0xe3b1,
  monetization_on_outlined: 0xf1dd,
  person_rounded: 0xf0071,
  refresh_rounded: 0xf00e9,
  movie_outlined: 0xf1f5,
  warning_rounded: 0xf02a1,
  edit_rounded: 0xf6fb,
  close_rounded: 0xf647,
  subscriptions_rounded: 0xf01ed,
  chevron_right_rounded: 0xf63b,
  arrow_back_rounded: 0xf572,
  arrow_back_ios_new_rounded: 0xf570,
  play_arrow_rounded: 0xf00a0,
  pause_rounded: 0xf0056,
  more_horiz_rounded: 0xf8d9,
  visibility_rounded: 0xf0293,
  visibility_off_rounded: 0xf0292,
  keyboard_arrow_down_rounded: 0xf82b,
  star_rounded: 0xf01d4,
  star_border_rounded: 0xf01cf,
  check_rounded: 0xf636,
  add_rounded: 0xf537,
  delete_outline_rounded: 0xf696,
  thumb_down_rounded: 0xf022f,
  sentiment_satisfied_alt_rounded: 0xf014f,
  share_rounded: 0xf016a,
} as const;

type IconName = keyof typeof phosphor | keyof typeof material;
export default function FlutterIcon({ name, size }: { name: IconName; size?: number }) {
  const regular = name in phosphor;
  const code = regular ? phosphor[name as keyof typeof phosphor] : material[name as keyof typeof material];
  return <i aria-hidden="true" className={regular ? "flutterIcon phosphor" : "flutterIcon material"}
    style={size ? {fontSize:size} : undefined}>{String.fromCodePoint(code)}</i>;
}

// Matches the two variants of Flutter's _RadioEpisodesIconPainter.
export function RadioEpisodesIcon({ outlined = false }: { outlined?: boolean }) {
  return <svg aria-hidden="true" width={outlined ? 26 : 24} height={outlined ? 26 : 24} viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M13 7h7M4 17h7"/><g fill={outlined ? "none" : "currentColor"} stroke={outlined ? "currentColor" : "none"}>
      <circle cx="5" cy="7" r="2.5"/><circle cx="19" cy="17" r="2.5"/>
    </g>
  </svg>;
}
