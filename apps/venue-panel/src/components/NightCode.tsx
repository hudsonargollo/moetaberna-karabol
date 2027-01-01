import './nightCode.css';

/** The code guests type once a night before their first song. */
export function NightCode({ code, compact = false }: { code: string | null | undefined; compact?: boolean }) {
  if (code === undefined) return null;
  if (code === null) {
    return compact ? null : (
      <p className="night-code night-code--missing">
        Para mostrar el código de esta noche, entra una vez al panel del personal en esta pantalla.
      </p>
    );
  }
  return (
    <div className={`night-code${compact ? ' night-code--compact' : ''}`}>
      <span className="night-code-label">
        <strong>Código de hoy</strong>
        {!compact && <span>Escríbelo en tu celular para pedir canción</span>}
      </span>
      <span className="night-code-digits" aria-label={code.split('').join(' ')}>
        {code}
      </span>
    </div>
  );
}
