/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CustomerRecord } from '../types/customer';
import {
  InboundEmailArchiveRecord,
  SenderVerificationResult,
} from '../types/salesOrder';

const FREE_WEBMAIL_DOMAINS = new Set([
  'gmail.com',
  'yahoo.com',
  'yahoo.com.ph',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'icloud.com',
  'proton.me',
  'protonmail.com',
  'aol.com',
  'ymail.com',
]);

/**
 * Extracts normalized lowercase domain from an email address.
 */
export function extractEmailDomain(email: string): string {
  const cleaned = String(email || '').trim().toLowerCase();
  const atIndex = cleaned.lastIndexOf('@');
  if (atIndex === -1 || atIndex === cleaned.length - 1) return '';
  return cleaned.slice(atIndex + 1).replace(/[>\s]+$/g, '');
}

/**
 * Normalizes common homoglyph spoofing substitutions (e.g. '1'->'l', '0'->'o', 'rn'->'m')
 * to catch look-alike domains like `sm-retai1.com` impersonating `sm-retail.com`.
 */
export function normalizeHomoglyphs(domain: string): string {
  return domain
    .toLowerCase()
    .replace(/rn/g, 'm')
    .replace(/vv/g, 'w')
    .replace(/0/g, 'o')
    .replace(/1/g, 'l')
    .replace(/3/g, 'e')
    .replace(/5/g, 's')
    .replace(/\|/g, 'l');
}

/**
 * Computes Levenshtein edit distance between two strings.
 */
export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const matrix: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0)
  );

  for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  return matrix[a.length][b.length];
}

function stripDomainTld(domain: string): string {
  const parts = domain.split('.');
  if (parts.length <= 1) return domain;
  // Handle .com.ph / .co.uk style two-part TLDs
  if (parts.length >= 3 && parts[parts.length - 1].length === 2 && parts[parts.length - 2].length <= 3) {
    return parts.slice(0, -2).join('.');
  }
  return parts.slice(0, -1).join('.');
}

/**
 * Evaluates whether an incoming PO email sender is verified, look-alike/spoofed,
 * staff-approved, quarantined, or unknown (requires human verification before extraction/encoding).
 */
export function evaluateSenderTrust(
  fromEmail: string,
  fromName: string,
  customers: CustomerRecord[],
  archivedEmails: InboundEmailArchiveRecord[] = []
): SenderVerificationResult {
  const normalizedEmail = String(fromEmail || '').trim().toLowerCase();
  const senderDomain = extractEmailDomain(normalizedEmail);

  // 1. Check prior staff quarantine / explicit trust decisions in Firestore archive
  const priorArchive = archivedEmails.find(
    (rec) => rec.fromEmail.trim().toLowerCase() === normalizedEmail
  );
  if (priorArchive?.senderTrustStatus === 'quarantined') {
    return {
      status: 'quarantined',
      senderEmail: normalizedEmail,
      senderDomain,
      reason: 'Sender was quarantined by staff as suspicious or unauthorized.',
    };
  }
  if (priorArchive?.senderTrustStatus === 'staff_approved') {
    return {
      status: 'staff_approved',
      senderEmail: normalizedEmail,
      senderDomain,
      reason: `Sender verified & trusted by ${priorArchive.verifiedBy || 'staff'}.`,
    };
  }

  // 2. Exact match against registered Customer Directory buyer emails
  const exactCustomer = customers.find(
    (c) => c.email && c.email.trim().toLowerCase() === normalizedEmail
  );
  if (exactCustomer) {
    return {
      status: 'verified',
      senderEmail: normalizedEmail,
      senderDomain,
      matchedCustomerId: exactCustomer.id,
      matchedCustomerName: exactCustomer.fullName,
      reason: `Verified registered buyer email for ${exactCustomer.fullName}.`,
    };
  }

  // 3. Collect all known corporate domains from customer emails & authorizedDomains
  const knownCorporateDomains: Array<{
    domain: string;
    customerId: string;
    customerName: string;
  }> = [];

  for (const cust of customers) {
    const emailDom = extractEmailDomain(cust.email || '');
    if (emailDom && !FREE_WEBMAIL_DOMAINS.has(emailDom)) {
      knownCorporateDomains.push({
        domain: emailDom,
        customerId: cust.id,
        customerName: cust.fullName,
      });
    }
    if (Array.isArray(cust.authorizedDomains)) {
      for (const dom of cust.authorizedDomains) {
        const cleanDom = String(dom || '').trim().toLowerCase();
        if (cleanDom && !FREE_WEBMAIL_DOMAINS.has(cleanDom)) {
          knownCorporateDomains.push({
            domain: cleanDom,
            customerId: cust.id,
            customerName: cust.fullName,
          });
        }
      }
    }
  }

  // Exact corporate domain match (different buyer at an already registered client company)
  if (senderDomain && !FREE_WEBMAIL_DOMAINS.has(senderDomain)) {
    const domainMatch = knownCorporateDomains.find((d) => d.domain === senderDomain);
    if (domainMatch) {
      return {
        status: 'verified',
        senderEmail: normalizedEmail,
        senderDomain,
        matchedCustomerId: domainMatch.customerId,
        matchedCustomerName: domainMatch.customerName,
        reason: `Verified corporate domain (@${senderDomain}) matching ${domainMatch.customerName}.`,
      };
    }

    // 4. Look-alike / Typosquatting / Homoglyph spoofing detection against registered corporate domains
    const normalizedSenderRoot = normalizeHomoglyphs(stripDomainTld(senderDomain));
    const normalizedSenderFull = normalizeHomoglyphs(senderDomain);

    for (const known of knownCorporateDomains) {
      const knownRoot = normalizeHomoglyphs(stripDomainTld(known.domain));
      const knownFull = normalizeHomoglyphs(known.domain);

      const fullDist = levenshteinDistance(normalizedSenderFull, knownFull);
      const rootDist = levenshteinDistance(normalizedSenderRoot, knownRoot);

      // Homoglyph exact match (e.g. sm-retai1.com -> sm-retail.com) OR very close edit distance (1-2 chars on >=5 char root)
      if (
        normalizedSenderFull === knownFull ||
        (knownRoot.length >= 5 && (rootDist <= 1 || (knownRoot.length >= 8 && rootDist <= 2))) ||
        (knownFull.length >= 8 && fullDist <= 2)
      ) {
        return {
          status: 'lookalike_warning',
          senderEmail: normalizedEmail,
          senderDomain,
          matchedCustomerId: known.customerId,
          matchedCustomerName: known.customerName,
          suspectedImpersonatedDomain: known.domain,
          reason: `Look-alike domain alert: "@${senderDomain}" closely mimics registered client domain "@${known.domain}" (${known.customerName}). Verify with client by phone before approving.`,
        };
      }
    }
  }

  // 5. Free webmail impersonation check (sender display name matches a known corporate client that uses a corporate domain)
  if (senderDomain && FREE_WEBMAIL_DOMAINS.has(senderDomain) && fromName.trim().length >= 4) {
    const lowerFromName = fromName.trim().toLowerCase();
    const impersonatedCorp = knownCorporateDomains.find((k) => {
      const custLower = k.customerName.toLowerCase();
      return (
        custLower.length >= 4 &&
        (lowerFromName.includes(custLower) || custLower.includes(lowerFromName))
      );
    });
    if (impersonatedCorp) {
      return {
        status: 'lookalike_warning',
        senderEmail: normalizedEmail,
        senderDomain,
        matchedCustomerId: impersonatedCorp.customerId,
        matchedCustomerName: impersonatedCorp.customerName,
        suspectedImpersonatedDomain: impersonatedCorp.domain,
        reason: `Free webmail (@${senderDomain}) using display name "${fromName}" while ${impersonatedCorp.customerName} normally orders from @${impersonatedCorp.domain}. Verify sender identity.`,
      };
    }
  }

  // 6. Unknown sender — hold for staff confirmation per PRD Module A
  return {
    status: 'unknown_sender',
    senderEmail: normalizedEmail,
    senderDomain,
    reason: `Unknown sender (${normalizedEmail || 'unidentified'}). Staff must verify sender legitimacy before approving PO extraction.`,
  };
}
