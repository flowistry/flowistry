import type { AnchorHTMLAttributes, ReactNode } from "react";
import { navigate } from "../router.js";

interface Props extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  to: string;
  children: ReactNode;
}

/** Anchor with SPA navigation; ctrl/shift/cmd-click still opens a real tab. */
export default function Link({ to, children, ...rest }: Props) {
  return (
    <a
      href={to}
      onClick={(e) => {
        if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          navigate(to);
        }
      }}
      {...rest}
    >
      {children}
    </a>
  );
}
