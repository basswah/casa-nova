import logoGold from '@/assets/brand/logo-gold.svg';

interface BrandMarkProps {
  label: string;
  compact?: boolean;
}

export default function BrandMark({ label, compact = false }: BrandMarkProps) {
  if (compact) {
    return (
      <span className="flex items-center gap-2 whitespace-nowrap">
        <img src="/favicon.svg" alt="" className="h-9 w-9 shrink-0 rounded-lg" />
        <span className="hidden sm:block text-sm font-bold text-brand-accent" dir="ltr" aria-hidden="true">Casa Nova</span>
        <span className="sr-only">{label}</span>
      </span>
    );
  }
  return <img src={logoGold} alt={label} className="relative w-48 sm:w-56 h-auto" />;
}
