// Logo officiel de l'AGADEV, posé sur une pastille blanche : lisible sur les
// fonds sombres (barre latérale, portail de connexion) comme sur fond clair.
import logo from '../assets/logo-agadev.png';

export function LogoAgadev({ taille = 38, className }: { taille?: number; className?: string }) {
  return (
    <span className={`logo-agadev${className ? ` ${className}` : ''}`} style={{ width: taille, height: taille }}>
      <img src={logo} alt="" width={Math.round(taille * 0.78)} height={Math.round(taille * 0.78)} />
    </span>
  );
}
