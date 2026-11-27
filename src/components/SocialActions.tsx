import React from 'react';

const actions = [
  {
    label: 'Like',
    icon: (
      <>
        <path d="M7 10v12" />
        <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H7V10l4.6-8a2 2 0 0 1 3.4 1.88Z" />
        <path d="M3 10h4v12H3a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z" />
      </>
    ),
  },
  {
    label: 'Follow',
    icon: (
      <>
        <circle cx="9" cy="7" r="4" />
        <path d="M3 21v-2a6 6 0 0 1 10-4.47" />
        <path d="M19 8v6M16 11h6" />
      </>
    ),
  },
  {
    label: 'Subscribe',
    icon: (
      <>
        <rect x="2" y="5" width="20" height="14" rx="4" />
        <path d="m10 9 5 3-5 3z" />
      </>
    ),
  },
];

export const SocialActions: React.FC = () => (
  <div className="flex flex-wrap justify-center gap-4 lg:gap-6">
    {actions.map(({ label, icon }) => (
      <div
        key={label}
        className="flex items-center gap-3 rounded-full border border-white/20 bg-slate-950/60 px-5 py-3 text-xl font-extrabold text-white lg:text-2xl"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-8 w-8 text-sky-300"
        >
          {icon}
        </svg>
        <span>{label}</span>
      </div>
    ))}
  </div>
);
