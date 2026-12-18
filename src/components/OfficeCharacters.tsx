import React from 'react';

export type CharacterSlug = 'yasser' | 'salma' | 'mohamed' | 'laila' | 'omar' | string;

interface CharacterSpriteProps {
  slug: CharacterSlug;
  status?: string;
  isMoving?: boolean;
  isSeated?: boolean;
  selected?: boolean;
  size?: number;
}

export const CharacterSprite: React.FC<CharacterSpriteProps> = ({
  slug,
  status = 'متصل',
  isMoving = false,
  isSeated = false,
  selected = false,
  size = 56,
}) => {
  const isWorking = status === 'يعمل';
  const isCalling = status === 'في مكالمة' || status === 'في اجتماع';
  const isBreak = status === 'في استراحة';
  const isOffline = status === 'غائب' || status === 'خارج الشركة' || status === 'في إجازة';

  const palettes: Record<
    string,
    {
      skin: string;
      hair: string;
      outfit: string;
      outfitAccent: string;
      shirt: string;
      pants: string;
    }
  > = {
    yasser: {
      skin: '#E6B89C',
      hair: '#1E293B',
      outfit: '#1E293B',
      outfitAccent: '#C59B42',
      shirt: '#F8FAFC',
      pants: '#0F172A',
    },
    salma: {
      skin: '#F1C7B0',
      hair: '#3B231E',
      outfit: '#3730A3',
      outfitAccent: '#E0E7FF',
      shirt: '#FFFBEB',
      pants: '#1E1B4B',
    },
    mohamed: {
      skin: '#DDA888',
      hair: '#18181B',
      outfit: '#0F766E',
      outfitAccent: '#99F6E4',
      shirt: '#F1F5F9',
      pants: '#1E293B',
    },
    laila: {
      skin: '#EDC2A8',
      hair: '#0F766E', // Hijab drape color
      outfit: '#1E3A5F',
      outfitAccent: '#BAE6FD',
      shirt: '#F8FAFC',
      pants: '#0F172A',
    },
    omar: {
      skin: '#E3B091',
      hair: '#27201C',
      outfit: '#B45309',
      outfitAccent: '#FDE68A',
      shirt: '#FFFFFF',
      pants: '#334155',
    },
  };

  const p = palettes[slug] || palettes.mohamed;

  return (
    <div
      className={`relative inline-flex items-center justify-center transition-transform duration-200 ${
        isMoving ? 'animate-bounce' : ''
      } ${selected ? 'scale-110' : ''}`}
      style={{ width: size, height: size }}
    >
      {/* Subtle speaking / calling pulse aura */}
      {isCalling && !isOffline && (
        <span className="absolute inset-0 rounded-full border-2 border-blue-500/45 animate-ping" />
      )}
      {selected && (
        <span className="absolute -inset-1 rounded-full border-2 border-blue-600/80 bg-blue-500/10" />
      )}

      <svg
        viewBox="0 0 64 68"
        width={size}
        height={size}
        className="drop-shadow-[0_4px_5px_rgba(15,23,42,0.18)] overflow-visible"
        aria-hidden="true"
      >
        {/* Ground shadow */}
        <ellipse cx="32" cy="63" rx="16" ry="4" fill="rgba(15,23,42,0.16)" />

        {/* Legs (hidden/tucked if seated at desk) */}
        {!isSeated ? (
          <g>
            <rect
              x="23"
              y="47"
              width="7"
              height="13"
              rx="3"
              fill={p.pants}
              transform={isMoving ? 'rotate(-8 26 47)' : undefined}
            />
            <rect
              x="34"
              y="47"
              width="7"
              height="13"
              rx="3"
              fill={p.pants}
              transform={isMoving ? 'rotate(8 37 47)' : undefined}
            />
            {/* Shoes */}
            <ellipse cx="26.5" cy="60.5" rx="4.5" ry="2.2" fill="#0F172A" />
            <ellipse cx="37.5" cy="60.5" rx="4.5" ry="2.2" fill="#0F172A" />
          </g>
        ) : (
          <g>
            {/* Seated lap hint */}
            <rect x="20" y="48" width="24" height="7" rx="3.5" fill={p.pants} />
          </g>
        )}

        {/* Torso / Suit / Shirt */}
        <path
          d="M19 34 C19 29, 45 29, 45 34 L44 50 C44 52, 20 52, 20 50 Z"
          fill={p.outfit}
        />
        {/* Inner shirt V / collar */}
        <polygon points="27,30 37,30 32,42" fill={p.shirt} />

        {/* Role / Style details on torso */}
        {slug === 'yasser' && (
          <>
            {/* Executive tie & gold lapel pin */}
            <polygon points="31,32 33,32 33.8,43 32,46 30.2,43" fill="#1D4ED8" />
            <circle cx="38.5" cy="36.5" r="1.4" fill={p.outfitAccent} />
          </>
        )}
        {slug === 'salma' && (
          <>
            {/* Blazer lapels + pearl necklace hint */}
            <path d="M27 31 Q32 36 37 31" fill="none" stroke="#FDE68A" strokeWidth="1.4" />
            <polygon points="25,30 29,30 30,41 25,38" fill="#312E81" />
            <polygon points="39,30 35,30 34,41 39,38" fill="#312E81" />
          </>
        )}

        {/* Arms */}
        <path
          d={isWorking ? 'M19 34 Q14 40 21 44' : 'M19 34 Q14 41 17 47'}
          fill="none"
          stroke={p.outfit}
          strokeWidth="5.5"
          strokeLinecap="round"
        />
        <path
          d={
            isBreak
              ? 'M45 34 Q50 39 46 43'
              : isWorking
                ? 'M45 34 Q50 40 43 44'
                : 'M45 34 Q50 41 47 47'
          }
          fill="none"
          stroke={p.outfit}
          strokeWidth="5.5"
          strokeLinecap="round"
        />
        {/* Hands */}
        <circle cx={isWorking ? 22 : 17} cy={isWorking ? 44 : 47} r="2.7" fill={p.skin} />
        <circle
          cx={isBreak ? 46 : isWorking ? 42 : 47}
          cy={isBreak ? 43 : isWorking ? 44 : 47}
          r="2.7"
          fill={p.skin}
        />

        {/* Coffee Cup when on break */}
        {isBreak && (
          <g transform="translate(44, 37)">
            <rect x="0" y="2" width="7" height="7" rx="1.5" fill="#FFFFFF" stroke="#64748B" strokeWidth="1" />
            <rect x="1" y="2.5" width="5" height="2" fill="#78350F" />
            <path d="M2 0 Q3 -2 4 0" fill="none" stroke="#94A3B8" strokeWidth="0.9" />
          </g>
        )}

        {/* Neck */}
        <rect x="29" y="25.5" width="6" height="5" rx="2" fill={p.skin} />

        {/* Back hair / Hijab base */}
        {slug === 'salma' && (
          <path d="M18 19 C17 10, 47 10, 46 19 L46 31 C43 32, 41 29, 41 26 L23 26 C23 29, 21 32, 18 31 Z" fill={p.hair} />
        )}
        {slug === 'laila' && (
          <path
            d="M17 18 C17 7, 47 7, 47 18 L47 32 C43 35, 38 34, 32 34 C26 34, 21 35, 17 32 Z"
            fill={p.hair}
          />
        )}

        {/* Head / Face */}
        <circle cx="32" cy="18" r="11.5" fill={p.skin} />

        {/* Facial Features */}
        {/* Eyes */}
        <circle cx="27.8" cy="18" r="1.45" fill="#0F172A" />
        <circle cx="36.2" cy="18" r="1.45" fill="#0F172A" />
        <circle cx="28.2" cy="17.5" r="0.45" fill="#FFFFFF" />
        <circle cx="36.6" cy="17.5" r="0.45" fill="#FFFFFF" />

        {/* Smile */}
        <path
          d={isCalling ? 'M29 22.5 Q32 25 35 22.5' : 'M28.5 22 Q32 24.5 35.5 22'}
          fill="none"
          stroke="#7C2D12"
          strokeWidth="1.35"
          strokeLinecap="round"
        />

        {/* Character-specific hair / glasses / beard / headset */}
        {slug === 'yasser' && (
          <>
            {/* Executive styled hair + neat beard */}
            <path
              d="M20.5 16 C20.5 7, 43.5 7, 43.5 16 C41 11.5, 23 11.5, 20.5 16 Z"
              fill={p.hair}
            />
            <path
              d="M21.5 20 C22 27.5, 27 30, 32 30 C37 30, 42 27.5, 42.5 20 C40.5 24, 37.5 25.5, 32 25.5 C26.5 25.5, 23.5 24, 21.5 20 Z"
              fill="#1E293B"
              opacity="0.88"
            />
          </>
        )}

        {slug === 'salma' && (
          <>
            {/* Side-swept front hair */}
            <path
              d="M20.5 15 C22 7, 42 7, 43.5 15 C38 11, 28 11, 20.5 15 Z"
              fill={p.hair}
            />
          </>
        )}

        {slug === 'mohamed' && (
          <>
            {/* Short tech fade + glasses + neck headphones */}
            <path
              d="M21 15 C21 6.5, 43 6.5, 43 15 C39 11, 25 11, 21 15 Z"
              fill={p.hair}
            />
            {/* Rectangular glasses */}
            <rect x="24" y="15.7" width="6.5" height="4.4" rx="1.2" fill="none" stroke="#0F172A" strokeWidth="1.25" />
            <rect x="33.5" y="15.7" width="6.5" height="4.4" rx="1.2" fill="none" stroke="#0F172A" strokeWidth="1.25" />
            <line x1="30.5" y1="17.8" x2="33.5" y2="17.8" stroke="#0F172A" strokeWidth="1.2" />
            {/* Headphones around neck */}
            <path d="M23 28 Q32 34 41 28" fill="none" stroke="#334155" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="22.5" cy="29" r="2.2" fill="#0F172A" />
            <circle cx="41.5" cy="29" r="2.2" fill="#0F172A" />
          </>
        )}

        {slug === 'laila' && (
          <>
            {/* Neat Hijab frame + round glasses */}
            <path
              d="M19.5 18 C19.5 8, 44.5 8, 44.5 18 C42 12.5, 22 12.5, 19.5 18 Z"
              fill="#0F766E"
            />
            <circle cx="27.8" cy="18" r="3.4" fill="none" stroke="#334155" strokeWidth="1.1" />
            <circle cx="36.2" cy="18" r="3.4" fill="none" stroke="#334155" strokeWidth="1.1" />
            <line x1="31.2" y1="18" x2="32.8" y2="18" stroke="#334155" strokeWidth="1.1" />
          </>
        )}

        {slug === 'omar' && (
          <>
            {/* Wavy styled hair + light beard */}
            <path
              d="M20 15.5 C20 6, 44 6, 44 15.5 C40 10.5, 35 12, 32 10.5 C28 12, 23 11, 20 15.5 Z"
              fill={p.hair}
            />
            <path
              d="M23 22 C24 27, 28 29, 32 29 C36 29, 40 27, 41 22 C38.5 25, 35.5 26, 32 26 C28.5 26, 25.5 25, 23 22 Z"
              fill="#27201C"
              opacity="0.45"
            />
          </>
        )}

        {/* Active Headset Mic when calling */}
        {isCalling && (
          <g>
            <path d="M20 16 C20 7, 44 7, 44 16" fill="none" stroke="#2563EB" strokeWidth="1.8" />
            <circle cx="20" cy="18" r="2.2" fill="#2563EB" />
            <path d="M20 19 Q24 23 29 23" fill="none" stroke="#2563EB" strokeWidth="1.2" />
          </g>
        )}

        {/* Working keyboard / active status light badge */}
        {isWorking && (
          <circle cx="51" cy="12" r="4" fill="#2563EB" stroke="#FFFFFF" strokeWidth="1.5" />
        )}
      </svg>
    </div>
  );
};
