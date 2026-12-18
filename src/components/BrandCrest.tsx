import { useState } from 'react';
import { GraduationCap } from 'lucide-react';

interface BrandCrestProps {
  sizeClassName?: string;
  alt?: string;
}

export function BrandCrest({
  sizeClassName = 'w-[72px] h-[72px]',
  alt = 'Maria Rubatto Catholic School crest',
}: BrandCrestProps) {
  const [imageError, setImageError] = useState(false);

  if (imageError) {
    return (
      <div
        className={`${sizeClassName} rounded-full bg-white p-1 flex items-center justify-center shrink-0 text-[#152a46] border border-[#d6ad32]/40`}
        aria-label={alt}
      >
        <GraduationCap className="w-1/2 h-1/2" aria-hidden="true" />
      </div>
    );
  }

  return (
    <img
      src="/img/1000034830.jpg"
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setImageError(true)}
      className={`${sizeClassName} object-contain rounded-full bg-white p-1 shrink-0`}
    />
  );
}
