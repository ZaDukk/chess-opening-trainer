import type { ReactNode } from 'react';

const make = (body: ReactNode, viewBox = '0 0 20 20') =>
  function Icon({ className = '' }: { className?: string }) {
    return (
      <svg className={`icon ${className}`} viewBox={viewBox} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        {body}
      </svg>
    );
  };

export const Back = make(<path d="M12.5 4 6.5 10l6 6" />);
export const Forward = make(<path d="m7.5 4 6 6-6 6" />);
export const ToStart = make(<path d="M14 4 8 10l6 6M5 4v12" />);
export const ToEnd = make(<path d="m6 4 6 6-6 6M15 4v12" />);
export const Up = make(<path d="m5 12 5-5 5 5" />);
export const Down = make(<path d="m5 8 5 5 5-5" />);
export const Check = make(<path d="m4 10.5 4 4 8-9" />);
export const Cross = make(<path d="m5 5 10 10M15 5 5 15" />);
export const Lock = make(<><rect x="4.5" y="9" width="11" height="8" rx="1.5" /><path d="M7 9V6.5a3 3 0 0 1 6 0V9" /></>);
export const Play = make(<path d="M7 4.5v11l8.5-5.5z" fill="currentColor" />);
export const Bulb = make(<path d="M7.5 14.5h5M8.5 17.5h3M10 2.5a5 5 0 0 0-3 9c.6.5 1 1.2 1 2h4c0-.8.4-1.5 1-2a5 5 0 0 0-3-9z" />);
export const Retry = make(<path d="M4 10a6 6 0 1 0 2-4.5M4 3v3.5h3.5" />);
export const Gear = make(<><circle cx="10" cy="10" r="2.6" /><path d="M10 2.5v2.2M10 15.3v2.2M2.5 10h2.2M15.3 10h2.2M4.7 4.7l1.6 1.6M13.7 13.7l1.6 1.6M15.3 4.7l-1.6 1.6M6.3 13.7l-1.6 1.6" /></>);
export const Pencil = make(<path d="m4 16 .8-3.6L13 4.2a1.6 1.6 0 0 1 2.3 0l.5.5a1.6 1.6 0 0 1 0 2.3l-8.2 8.2z" />);
export const Plus = make(<path d="M10 4v12M4 10h12" />);
export const Trash = make(<path d="M4 6h12M8 6V4h4v2M5.5 6l.8 11h7.4l.8-11" />);
export const Flag = make(<path d="M5 17.5v-15M5 3.5h9l-2 3.5 2 3.5H5" />);
export const Chip = make(<><rect x="5.5" y="5.5" width="9" height="9" rx="1.5" /><path d="M8 2.5v3M12 2.5v3M8 14.5v3M12 14.5v3M2.5 8h3M2.5 12h3M14.5 8h3M14.5 12h3" /></>);
export const Park = make(<><circle cx="10" cy="10" r="7" /><path d="M8 7v6M12 7v6" /></>);
export const Download = make(<path d="M10 3v9M6 8.5l4 4 4-4M4 16.5h12" />);
export const Upload = make(<path d="M10 13V4M6 7.5l4-4 4 4M4 16.5h12" />);
export const Loop = make(<path d="M4 8.5A6 6 0 0 1 15 7M16 3.5V7h-3.5M16 11.5A6 6 0 0 1 5 13M4 16.5V13h3.5" />);

/** The mark: a fianchettoed bishop behind its pawns. */
export const Mark = ({ className = '' }: { className?: string }) => (
  <svg className={`mark ${className}`} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <rect x="1" y="9" width="6.5" height="6.5" rx="1.2" fill="currentColor" opacity=".55" />
    <rect x="8.75" y="1.5" width="6.5" height="6.5" rx="1.2" fill="currentColor" opacity=".55" />
    <rect x="16.5" y="9" width="6.5" height="6.5" rx="1.2" fill="currentColor" opacity=".55" />
    <rect x="8.75" y="9" width="6.5" height="6.5" rx="1.2" fill="var(--accent-ink)" />
    <rect x="8.75" y="16.5" width="6.5" height="6.5" rx="1.2" fill="currentColor" opacity=".55" />
  </svg>
);
