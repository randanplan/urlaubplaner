interface DachserLogoProps {
  size?: 'sm' | 'md' | 'lg';
  fullWidth?: boolean;
}

export function DachserLogo({ size = 'md', fullWidth = false }: DachserLogoProps) {
  const paddingClass =
    size === 'sm'
      ? 'px-2.5 py-1.5'
      : size === 'lg'
        ? 'px-6 py-4'
        : 'px-4 py-3';

  const wordmarkClass =
    size === 'sm'
      ? 'text-[14px] tracking-[0.06em]'
      : size === 'lg'
        ? 'text-[34px] tracking-[0.05em]'
        : 'text-[22px] tracking-[0.06em]';

  const taglineClass =
    size === 'sm'
      ? 'text-[7px] tracking-[0.02em] mt-0.5'
      : size === 'lg'
        ? 'text-[13px] tracking-[0.02em] mt-1'
        : 'text-[9.5px] tracking-[0.02em] mt-0.5';

  return (
    <div
      className={`inline-flex flex-col items-center justify-center bg-[#FBBA00] select-none rounded-[2px] shadow-xs ${paddingClass} ${
        fullWidth ? 'w-full' : ''
      }`}
      aria-label="DACHSER Intelligent Logistics"
    >
      <span
        className={`font-black uppercase leading-none text-[#003B7A] ${wordmarkClass}`}
      >
        DACHSER
      </span>
      <span className={`font-semibold leading-none text-[#003B7A] ${taglineClass}`}>
        Intelligent Logistics
      </span>
    </div>
  );
}
