// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial

/**
 * Clases de la pastilla CVSS según la severidad del puntaje (no según el umbral del Admin):
 * crítica ≥ 9 en rojo, alta 7–8.9 en naranja, media 4–6.9 en ámbar y baja en gris.
 */
export function cvssBadgeClass(score: number): string {
  if (score >= 9) return 'bg-rose-500/15 border-rose-500/40 text-rose-300';
  if (score >= 7) return 'bg-orange-500/15 border-orange-500/40 text-orange-300';
  if (score >= 4) return 'bg-amber-500/10 border-amber-500/30 text-amber-300';
  return 'bg-zinc-800/80 border-zinc-700 text-zinc-300';
}

/** Ficha pública del identificador: ENISA EUVD para `EUVD-*`, NVD para `CVE-*`. */
export function vulnerabilityUrl(id: string): string {
  const clean = id.trim().toUpperCase();
  return clean.startsWith('EUVD-')
    ? `https://euvd.enisa.europa.eu/vulnerability/${encodeURIComponent(clean)}`
    : `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(clean)}`;
}
