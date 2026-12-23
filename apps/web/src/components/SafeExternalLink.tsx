import { isSafeHttpUrl } from '@hub/shared';
import type { ReactNode } from 'react';

interface SafeExternalLinkProps {
  href: string | null | undefined;
  className?: string;
  children: ReactNode;
  title?: string;
}

export function SafeExternalLink({
  href,
  className,
  children,
  title,
}: SafeExternalLinkProps) {
  if (!isSafeHttpUrl(href)) {
    return (
      <span className={className} title={title}>
        {children}
      </span>
    );
  }

  return (
    <a
      href={href!}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      title={title}
    >
      {children}
    </a>
  );
}
