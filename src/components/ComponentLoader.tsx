import React from 'react';

interface ComponentLoaderProps {
  className?: string;
  minHeight?: string;
}

export const ComponentLoader: React.FC<ComponentLoaderProps> = ({
  className = '',
  minHeight = 'min-h-[200px]',
}) => {
  return (
    <div
      className={`w-full ${minHeight} flex flex-col items-center justify-center p-6 rounded-2xl ${className}`}
      role="status"
      aria-live="polite"
    >
      <div className="w-7 h-7 rounded-full border-2 border-brand/25 border-t-brand animate-spin mb-2.5" />
      <span className="text-xs font-medium text-slate-500">
        Loading…
      </span>
    </div>
  );
};

export default ComponentLoader;
