import Image from 'next/image';

export default function BrandMark({ size, className }: { size: number; className?: string }) {
  return <Image src="/brand-mark.svg" alt="" aria-hidden width={size} height={size} className={className} />;
}
