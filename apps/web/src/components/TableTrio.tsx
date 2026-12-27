// The Table button's picture: two people and a robot, two of whom wave now and
// then. Inline rather than an <img> so the animation setting can stop it.
// The shapes are drawn three times (white edge, plum outline, colour), as the
// card icons are (assets/icons/STYLE.md), but without <use>, so that the waving
// arms take their outlines with them.
const shapes = (
  <>
    <path fill="#5d5579" d="M15 45H31V62H24.5V52H21.5V62H15Z"/>
    <path fill="#4da6ff" d="M17 29H29Q32 29 33.5 31.5L38 40L33.5 43L31 39V48H15V34L12 32Q13.5 29 17 29Z"/>
    <g className="table-trio__wave table-trio__wave--person">
    <path fill="#a8683c" d="M9 41L13 43L12 49A3 3 0 0 1 6.5 47Z"/>
    <path fill="#4da6ff" d="M12 32L17 31L15 38L12.5 45L7.5 43Z"/>
    </g>
    <path fill="#a8683c" d="M33.5 43L38 40L42 45L39 49.5Z"/>
    <circle cx="23" cy="17" r="10.5" fill="#a8683c"/>
    <path fill="#453d60" d="M12.5 17Q11 5 23 5Q35 5 33.5 17Q31 15 30 11.5Q23 14 16 11.5Q15 15 12.5 17Z"/>
    <path fill="#e0601a" d="M58 4Q72 4 71 19Q71 28 74 33Q66 36 58 34Q50 36 42 33Q45 28 45 19Q44 4 58 4Z"/>
    <path fill="#f0d3a8" d="M52 52H56.5V62H52ZM59.5 52H64V62H59.5Z"/>
    <path fill="#ffc83d" d="M53 30H63Q66 30 67 32L72.5 40L68.5 43.5L65 40L70 55H46L51 40L47.5 43.5L43.5 40L49 32Q50 30 53 30Z"/>
    <path fill="#f0d3a8" d="M43.5 40L47.5 43.5L42 49.5L38.5 45ZM72.5 40L68.5 43.5L74 49.5L77.5 45Z"/>
    <circle cx="58" cy="18" r="9.5" fill="#f0d3a8"/>
    <path fill="#e0601a" d="M47.5 19Q46.5 7 58 7Q69.5 7 68.5 19Q63 17 60 11Q56 17 47.5 19Z"/>
    <circle cx="40.2" cy="47.5" r="3.6" fill="#a8683c" stroke="#2d1746" strokeWidth="2"/>
    <path fill="none" d="M93 8V4"/>
    <circle cx="93" cy="4.5" r="3" fill="#f04e4e"/>
    <path fill="#7d84a0" d="M85 47H91V62H83V58H85ZM95 47H101V58H103V62H95Z"/>
    <path fill="#7d84a0" d="M84 32L87 37L78 48.5L74 45Z"/>
    <g className="table-trio__wave table-trio__wave--robot">
    <path fill="#7d84a0" d="M102 32L99 37L106 34L112 24L107.5 21.5L103.5 29Z"/>
    <circle cx="110" cy="21.5" r="3.5" fill="#aab1c8"/>
    </g>
    <rect x="84" y="29" width="18" height="21" rx="3" fill="#3ecfc0"/>
    <rect x="81" y="8" width="24" height="19" rx="5" fill="#dfe3f0"/>
    <rect x="84.5" y="12" width="17" height="11" rx="3.5" fill="#2d1746"/>
    <circle cx="89.5" cy="16.5" r="2" fill="#3ecfc0"/><circle cx="96.5" cy="16.5" r="2" fill="#3ecfc0"/>
    <path fill="none" stroke="#3ecfc0" strokeWidth="1.5" d="M90.5 20.3H95.5"/>
    <circle cx="93" cy="38" r="3.5" fill="#ffc83d" stroke="#2d1746" strokeWidth="2"/>
    <circle cx="75.8" cy="47.5" r="3.6" fill="#aab1c8" stroke="#2d1746" strokeWidth="2"/>
    <g fill="#2d1746"><ellipse cx="19" cy="18" rx="1.5" ry="1.9"/><ellipse cx="27" cy="18" rx="1.5" ry="1.9"/><ellipse cx="54.3" cy="19" rx="1.5" ry="1.9"/><ellipse cx="61.7" cy="19" rx="1.5" ry="1.9"/></g>
    <path fill="none" stroke="#2d1746" strokeWidth="1.7" d="M20 22.5Q23 25 26 22.5M55.5 23Q58 25 60.5 23"/>
  </>
)

export function TableTrio({ animated }: { animated: boolean }) {
  return (
    <svg
      className={`mode-card__art${animated ? ' table-trio--animated' : ''}`}
      viewBox="1 -4 117 71"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <g stroke="#fff" strokeWidth="8">
        {shapes}
      </g>
      <g stroke="#2d1746" strokeWidth="4.5">
        {shapes}
      </g>
      {shapes}
    </svg>
  )
}
