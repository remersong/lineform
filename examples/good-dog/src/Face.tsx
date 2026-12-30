// The dog, too close to the phone. Sits on the collar and fits whatever room is above it; everything it feels is in
// the eyes, the brows and what's in its mouth.
import type { Mood } from "./mood";

export const INK = "#111417";
export const FUR = "#f6f9fc";
const PINK = "#ff9db0";
const TONGUE = "#ff6f8b";

/** `look` is where the eyes point, -1 to 1 each way. */
export function Face({ mood, look, patted }: { mood: Mood; look: { x: number; y: number }; patted: boolean }) {
  const shut = mood === "asleep" || patted;
  const begging = mood === "hungry";
  const px = look.x * 13;
  const py = look.y * 11;
  return (
    <svg viewBox="0 0 390 632" preserveAspectRatio="xMidYMax meet" className={`face face-${patted ? "patted" : mood}`} aria-hidden>
      <g className="head">
        {/* Spots that aren't on anything in particular */}
        <g fill={INK}>
          <path d="M150 196 c18 -14 46 -8 50 12 c3 18 -14 30 -34 26 c-20 -3 -32 -24 -16 -38 Z" />
          <path d="M306 214 c10 -8 26 -4 27 8 c1 11 -10 17 -21 14 c-11 -3 -15 -15 -6 -22 Z" />
          <circle cx="232" cy="262" r="8" />
          <path d="M58 478 c12 -10 32 -5 34 9 c2 13 -11 21 -25 18 c-13 -3 -19 -18 -9 -27 Z" />
          <circle cx="104" cy="528" r="6" />
          <circle cx="330" cy="470" r="9" />
          <path d="M318 508 c13 -8 31 -1 30 12 c-1 12 -15 17 -27 12 c-11 -5 -14 -18 -3 -24 Z" />
        </g>
        <g className="ear ear-l"><path d="M-70 150 C-10 112 62 150 74 236 C86 328 74 452 28 470 C-10 484 -62 420 -80 340 C-94 268 -112 178 -70 150 Z" fill={INK} /></g>
        <g className="ear ear-r"><path d="M460 150 C400 112 330 154 320 240 C311 330 322 446 366 466 C404 482 452 420 470 340 C484 268 502 178 460 150 Z" fill={INK} /></g>
        {/* The patch around one eye */}
        <path d="M212 330 C216 276 268 262 304 288 C338 314 330 380 294 398 C254 416 208 384 212 330 Z" fill={INK} />
        {/* Eyes */}
        {shut ? (
          <g fill="none" strokeWidth="9" strokeLinecap="round">
            <path d="M88 346 C104 366 140 366 156 346" stroke={INK} />
            <path d="M236 346 C252 366 288 366 304 346" stroke={FUR} />
          </g>
        ) : (
          <g className="eyes">
            {[122, 270].map((x) => (
              <g key={x}>
                <ellipse cx={x} cy="340" rx="39" ry={begging ? 43 : 39} fill="#fff" stroke={x < 200 ? INK : FUR} strokeWidth="6" />
                <g transform={`translate(${px} ${py})`}>
                  <circle cx={x} cy="340" r="25" fill="#58b7e6" />
                  <circle cx={x} cy="340" r={begging ? 20 : 14} fill={INK} />
                  <circle cx={x + 8} cy="331" r="6.5" fill="#fff" />
                </g>
              </g>
            ))}
          </g>
        )}
        {/* Brows: the whole performance */}
        <g className="brows" fill="none" strokeWidth="11" strokeLinecap="round">
          <path d={begging ? "M84 288 Q112 262 146 270" : mood === "walk" ? "M82 266 Q116 244 148 262" : "M86 284 Q118 270 148 284"} stroke={INK} opacity={shut ? 0 : 1} />
          <path d={begging ? "M308 288 Q280 262 246 270" : mood === "walk" ? "M310 266 Q276 244 244 262" : "M306 284 Q274 270 244 284"} stroke={FUR} opacity={shut || mood === "awake" ? 0 : 1} />
        </g>
        {/* Muzzle */}
        <g className="muzzle">
          {mood === "awake" && !patted && <path className="tongue" d="M166 588 C163 612 174 628 198 628 C222 628 229 612 226 588 Z" fill={TONGUE} />}
          {mood === "walk" && !patted && (
            <g className="leash">
              <path d="M-130 1000 C-90 720 60 596 196 600 C332 596 482 720 522 1000" fill="none" stroke="#0a8f4e" strokeWidth="26" />
            </g>
          )}
          <path d="M196 456 C120 456 74 512 84 566 C94 616 166 622 196 582 C226 622 298 616 308 566 C318 512 272 456 196 456 Z" fill={FUR} />
          <path d="M84 556 C90 616 166 622 196 582 C226 622 302 616 308 556" fill="none" stroke={INK} strokeWidth="8" strokeLinecap="round" />
          <path d="M196 540 V584" stroke={INK} strokeWidth="8" strokeLinecap="round" />
          <g fill={INK}><circle cx="132" cy="554" r="4.5" /><circle cx="150" cy="572" r="4.5" /><circle cx="122" cy="576" r="4.5" /><circle cx="260" cy="554" r="4.5" /><circle cx="242" cy="572" r="4.5" /><circle cx="270" cy="576" r="4.5" /></g>
          {begging && !patted && <path className="lick" d="M232 604 C250 640 306 628 312 590 C314 566 296 556 284 572 C272 590 250 600 232 604 Z" fill={TONGUE} stroke={INK} strokeWidth="6" strokeLinejoin="round" />}
          <g className="nose">
            <path d="M196 432 C250 428 278 452 270 484 C262 518 222 546 196 546 C170 546 130 518 122 484 C114 452 142 428 196 432 Z" fill={INK} />
            <path d="M160 490 c-14 -6 -20 6 -12 14 M232 490 c14 -6 20 6 12 14" stroke={PINK} strokeWidth="6" fill="none" strokeLinecap="round" />
            <path d="M156 454 C172 444 196 444 212 447" stroke="#fff" strokeWidth="8" strokeLinecap="round" fill="none" />
          </g>
        </g>
      </g>
    </svg>
  );
}
