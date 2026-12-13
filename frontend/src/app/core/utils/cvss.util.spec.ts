// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { cvssBadgeClass, vulnerabilityUrl } from './cvss.util';

describe('cvss.util', () => {
  it('colorea por severidad del puntaje', () => {
    expect(cvssBadgeClass(9.8)).toContain('rose');
    expect(cvssBadgeClass(9)).toContain('rose');
    expect(cvssBadgeClass(8.9)).toContain('orange');
    expect(cvssBadgeClass(7)).toContain('orange');
    expect(cvssBadgeClass(5.3)).toContain('amber');
    expect(cvssBadgeClass(2.1)).toContain('zinc');
  });

  it('enlaza EUVD o NVD según el identificador', () => {
    expect(vulnerabilityUrl('EUVD-2026-154358')).toBe(
      'https://euvd.enisa.europa.eu/vulnerability/EUVD-2026-154358',
    );
    expect(vulnerabilityUrl('cve-2026-1234')).toBe(
      'https://nvd.nist.gov/vuln/detail/CVE-2026-1234',
    );
  });
});
