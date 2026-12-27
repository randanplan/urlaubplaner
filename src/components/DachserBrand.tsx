interface DachserLogoProps {
  size?: 'sm' | 'md' | 'lg';
  fullWidth?: boolean;
}

export function DachserLogo({ size = 'md', fullWidth = false }: DachserLogoProps) {
  const sizeClass = fullWidth
    ? 'w-full h-auto'
    : size === 'sm'
      ? 'h-9 w-auto'
      : size === 'lg'
        ? 'w-64 sm:w-72 h-auto'
        : 'h-12 w-auto';

  return (
    <img
      src="/dachser-logo.svg"
      alt="DACHSER Intelligent Logistics"
      draggable={false}
      className={`block rounded-[2px] shadow-xs select-none ${sizeClass}`}
    />
  );
}
