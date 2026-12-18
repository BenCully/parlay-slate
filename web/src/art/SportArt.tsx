import { useId } from 'react';
import { SPORT_ACCENT } from '../features/sport-accent';
import type { SportId } from '../features/sport-id';
import { INK } from './palette';

const WORD: Record<SportId, string> = {
  football: 'FOOTBALL',
  soccer: 'SOCCER',
  hockey: 'HOCKEY',
  basketball: 'BASKETBALL',
  baseball: 'BASEBALL',
  f1: 'FORMULA',
};

export type TicketArtData = {
  legacy: boolean;
  legs: readonly { number: number }[];
};

/** Static sport, ticket, or empty emblem. No canvas and no WebGL. */
export function SportEmblem({
  sport,
  mode,
  ticket = null,
}: {
  sport: SportId;
  mode: 'sport' | 'ticket' | 'empty';
  ticket?: TicketArtData | null;
}) {
  const id = useId().replace(/:/g, '');
  const accent = mode === 'sport' ? SPORT_ACCENT[sport] : INK.mint;
  return (
    <svg
      viewBox="0 0 640 360"
      aria-hidden="true"
      focusable="false"
      data-sport-illustration={sport}
      data-scene-mode={mode}
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <radialGradient id={`${id}-glow`} cx="50%" cy="46%" r="42%">
          <stop offset="0%" stopColor={accent} stopOpacity="0.55" />
          <stop offset="100%" stopColor={accent} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-rim`} x1="18%" y1="0%" x2="82%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="42%" stopColor={accent} stopOpacity="0.35" />
          <stop offset="100%" stopColor="#05070a" stopOpacity="0.55" />
        </linearGradient>
      </defs>
      <rect width="640" height="360" fill={INK.night} />
      <ellipse cx="330" cy="176" rx="168" ry="108" fill={`url(#${id}-glow)`} />
      {mode === 'sport' ? (
        <text
          x="24"
          y="248"
          fill={INK.text}
          fillOpacity="0.07"
          fontFamily="Avenir Next, Segoe UI, sans-serif"
          fontSize="92"
          fontWeight="700"
        >
          {WORD[sport]}
        </text>
      ) : null}
      <ellipse cx="330" cy="286" rx="188" ry="26" fill={INK.graphite} />
      <ellipse cx="330" cy="278" rx="150" ry="16" fill="#0b0f14" opacity="0.85" />
      {mode === 'ticket' ? (
        <TicketArt ticket={ticket} />
      ) : mode === 'empty' ? (
        <EmptyArt />
      ) : (
        <SportMark sport={sport} rim={`url(#${id}-rim)`} accent={accent} />
      )}
      <path d="M168 300 H492" stroke={accent} strokeOpacity="0.9" strokeWidth="2" />
    </svg>
  );
}

export function TicketEmblem({ ticket }: { ticket: TicketArtData | null }) {
  const empty = !ticket || ticket.legacy || ticket.legs.length === 0;
  return <SportEmblem sport="football" mode={empty ? 'empty' : 'ticket'} ticket={ticket} />;
}

function SportMark({ sport, rim, accent }: { sport: SportId; rim: string; accent: string }) {
  if (sport === 'football') {
    return (
      <g>
        <path d="M250 268 H430 M268 276 H400 M286 284 H390" stroke={INK.yard} strokeWidth="2" />
        <g transform="translate(338 168) rotate(-36)">
          <ellipse cx="18" cy="10" rx="78" ry="40" fill={INK.leatherDeep} />
          <ellipse cx="0" cy="0" rx="92" ry="46" fill={INK.leather} stroke={rim} strokeWidth="3" />
          <ellipse cx="-8" cy="-6" rx="70" ry="30" fill="#a85c3a" />
          <path d="M-6 -18 H10 M-8 -8 H12 M-8 2 H12 M-6 12 H10" stroke={INK.lace} strokeWidth="3" />
          <path d="M2 -24 V24" stroke={INK.lace} strokeWidth="2" />
        </g>
      </g>
    );
  }
  if (sport === 'soccer') {
    return (
      <g>
        <ellipse cx="330" cy="250" rx="108" ry="22" fill="none" stroke={INK.pitch} strokeWidth="10" />
        <path d="M300 232 A40 16 0 0 1 360 232" fill="none" stroke={accent} strokeWidth="2" />
        <ellipse cx="348" cy="176" rx="58" ry="52" fill="#cfc8ba" />
        <circle cx="330" cy="164" r="62" fill={INK.ball} stroke={rim} strokeWidth="3" />
        <path d="M330 112 L352 130 L344 156 L316 156 L308 130 Z" fill={INK.panel} />
        <path
          d="M286 150 L308 130 L316 156 L294 180 L272 164 Z M374 150 L352 130 L344 156 L366 180 L388 164 Z M316 188 L344 156 L366 180 L338 206 L316 188 Z"
          fill="none"
          stroke={INK.panel}
          strokeWidth="3"
        />
      </g>
    );
  }
  if (sport === 'hockey') {
    return (
      <g>
        <ellipse cx="330" cy="236" rx="108" ry="30" fill="none" stroke={accent} strokeWidth="3" />
        <ellipse cx="348" cy="196" rx="78" ry="24" fill={INK.puckSide} />
        <ellipse cx="330" cy="184" rx="78" ry="24" fill={INK.puckTop} stroke={rim} strokeWidth="3" />
        <path d="M286 178 H374" stroke="#d7e6f5" strokeWidth="3" />
      </g>
    );
  }
  if (sport === 'basketball') {
    return (
      <g>
        <path d="M236 246 Q330 176 424 246" fill="none" stroke={accent} strokeWidth="3" />
        <ellipse cx="352" cy="176" rx="58" ry="54" fill="#a84e22" />
        <circle cx="330" cy="162" r="64" fill={INK.orange} stroke={rim} strokeWidth="3" />
        <path
          d="M266 162 H394 M330 100 V224 M292 118 Q330 162 292 206 M368 118 Q330 162 368 206"
          fill="none"
          stroke={INK.channel}
          strokeWidth="3"
        />
      </g>
    );
  }
  if (sport === 'baseball') {
    return (
      <g>
        <path d="M286 262 L330 214 L374 262" fill="none" stroke={accent} strokeWidth="3" />
        <ellipse cx="348" cy="174" rx="56" ry="52" fill="#ddd8cc" />
        <circle cx="330" cy="162" r="62" fill={INK.baseball} stroke={rim} strokeWidth="3" />
        <path d="M286 132 Q312 162 286 194 M374 132 Q348 162 374 194" fill="none" stroke={INK.stitch} strokeWidth="3" />
        <path
          d="M294 144 V152 M294 164 V172 M294 184 V192 M366 144 V152 M366 164 V172 M366 184 V192"
          stroke={INK.stitch}
          strokeWidth="2"
        />
      </g>
    );
  }
  return (
    <g>
      <path d="M188 250 H472" stroke={INK.graphite} strokeWidth="16" />
      <path d="M188 250 H472" stroke={accent} strokeWidth="4" strokeDasharray="16 10" />
      <ellipse cx="356" cy="176" rx="62" ry="70" fill={INK.sidewall} />
      <ellipse cx="330" cy="164" rx="74" ry="70" fill={INK.rubber} stroke={rim} strokeWidth="3" />
      <ellipse cx="330" cy="164" rx="46" ry="44" fill="none" stroke={INK.rim} strokeWidth="8" />
      <ellipse cx="330" cy="164" rx="16" ry="15" fill={INK.hub} />
      <path d="M330 112 V216 M286 164 H374 M300 128 L360 200 M360 128 L300 200" stroke={INK.rim} strokeWidth="3" />
    </g>
  );
}

function EmptyArt() {
  return <TicketArt ticket={null} />;
}

function TicketArt({ ticket }: { ticket: TicketArtData | null }) {
  const count = ticket && !ticket.legacy ? Math.min(ticket.legs.length, 3) : 0;
  if (!count) {
    return (
      <g transform="translate(330 176) rotate(-18)">
        <rect x="-78" y="-48" width="156" height="96" rx="18" fill={INK.raised} stroke={INK.mint} strokeWidth="2" />
        <circle cx="0" cy="-4" r="16" fill="none" stroke={INK.mint} strokeWidth="2" />
        <path d="M-36 22 H36" stroke={INK.mute} strokeWidth="3" />
      </g>
    );
  }
  const spots = count === 2 ? [246, 414] : [196, 330, 464];
  return (
    <g>
      <path d="M210 214 H450" stroke="#243140" strokeWidth="10" strokeLinecap="round" />
      <circle cx="330" cy="176" r="10" fill="none" stroke={INK.mute} strokeWidth="2" />
      {spots.map((x, index) => {
        const previous = spots.at(index - 1);
        return (
          <g key={x}>
            {previous != null ? (
              <path d={`M${previous + 36} 168 H${x - 36}`} stroke={INK.mint} strokeWidth="2" />
            ) : null}
            <circle cx={x} cy="168" r="32" fill={INK.raised} stroke={INK.text} strokeWidth="2" />
            <text
              x={x}
              y="174"
              textAnchor="middle"
              fill={INK.text}
              fontSize="16"
              fontFamily="Avenir Next, Segoe UI, sans-serif"
            >
              {ticket?.legs[index]?.number ?? index + 1}
            </text>
          </g>
        );
      })}
    </g>
  );
}
