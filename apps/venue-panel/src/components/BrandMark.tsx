import logo from '../assets/logo.webp';

/**
 * The bar's own neon "Moe" script, reused rather than re-typeset: staff should
 * recognise this tool as part of Moe Taberna the moment it opens, and the mark is
 * the only part of the brand that carries no meaning as plain text.
 *
 * variant="bar"  — the topbar lockup (mark + small print beside it).
 * variant="hero" — the login card / crash screen, mark stacked over its rule.
 */
export function BrandMark({
  sub = 'Open Mic · Panel',
  variant = 'bar',
}: {
  sub?: string;
  variant?: 'bar' | 'hero';
}) {
  if (variant === 'hero') {
    return (
      <span className="login-brand">
        <img className="brand-mark" src={logo} alt="Moe Taberna" />
        <span className="brand-rule" aria-hidden="true" />
        <span className="login-name">Taberna · Open Mic</span>
      </span>
    );
  }

  return (
    <span className="brand">
      <img className="brand-mark" src={logo} alt="Moe Taberna" />
      <span className="brand-text">
        <span className="brand-name">Taberna</span>
        <span className="brand-sub">{sub}</span>
      </span>
    </span>
  );
}
