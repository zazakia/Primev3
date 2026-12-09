/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  LearnedMappingRule,
  MappingRuleType,
  OrderLineItem,
  SalesOrder,
} from '../types/salesOrder';

export function normalizeCompanyKey(companyName: string): string {
  return String(companyName || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

export function normalizeSourceKey(value: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function buildMappingRuleId(
  clientCompany: string,
  ruleType: MappingRuleType,
  sourceValue: string
): string {
  const companySlug = normalizeCompanyKey(clientCompany) || 'generic';
  const sourceSlug = normalizeSourceKey(sourceValue)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return `map_${companySlug}_${ruleType}_${sourceSlug || 'val'}`.slice(0, 120);
}

export interface AppliedMappingResult {
  mappedOrder: Partial<SalesOrder>;
  appliedRuleIds: string[];
  appliedSummaries: string[];
}

/**
 * Applies learned client-specific SKU, UOM, and ship-to delivery address mappings
 * to an AI-extracted suggested sales order before presenting it in Split-Screen Verification.
 */
export function applyLearnedMappings(
  suggestedOrder: Partial<SalesOrder>,
  rules: LearnedMappingRule[]
): AppliedMappingResult {
  if (!rules || rules.length === 0) {
    return {
      mappedOrder: suggestedOrder,
      appliedRuleIds: [],
      appliedSummaries: [],
    };
  }

  const companyKey = normalizeCompanyKey(
    suggestedOrder.clientCompany || suggestedOrder.clientName || ''
  );
  if (!companyKey) {
    return {
      mappedOrder: suggestedOrder,
      appliedRuleIds: [],
      appliedSummaries: [],
    };
  }

  const clientRules = rules.filter((r) => r.clientCompanyKey === companyKey);
  if (clientRules.length === 0) {
    return {
      mappedOrder: suggestedOrder,
      appliedRuleIds: [],
      appliedSummaries: [],
    };
  }

  const skuMap = new Map<string, LearnedMappingRule>();
  const uomMap = new Map<string, LearnedMappingRule>();
  const shipToMap = new Map<string, LearnedMappingRule>();

  for (const rule of clientRules) {
    const key = normalizeSourceKey(rule.sourceValue);
    if (!key) continue;
    if (rule.ruleType === 'sku') skuMap.set(key, rule);
    else if (rule.ruleType === 'uom') uomMap.set(key, rule);
    else if (rule.ruleType === 'ship_to') shipToMap.set(key, rule);
  }

  const appliedRuleIds: string[] = [];
  const appliedSummaries: string[] = [];

  let nextDeliveryAddress = suggestedOrder.deliveryAddress;
  if (nextDeliveryAddress) {
    const addrRule = shipToMap.get(normalizeSourceKey(nextDeliveryAddress));
    if (addrRule && addrRule.targetValue !== nextDeliveryAddress) {
      nextDeliveryAddress = addrRule.targetValue;
      appliedRuleIds.push(addrRule.id);
      appliedSummaries.push(`Ship-To mapped → "${addrRule.targetValue}"`);
    }
  }

  const nextLineItems: OrderLineItem[] | undefined = Array.isArray(suggestedOrder.lineItems)
    ? suggestedOrder.lineItems.map((item) => {
        let nextCode = item.itemCode;
        let nextDesc = item.description;
        let nextUom = item.uom;

        const skuRule =
          skuMap.get(normalizeSourceKey(item.itemCode)) ||
          skuMap.get(normalizeSourceKey(item.description));
        if (skuRule && skuRule.targetValue && skuRule.targetValue !== item.itemCode) {
          nextCode = skuRule.targetValue;
          if (skuRule.targetDescription) {
            nextDesc = skuRule.targetDescription;
          }
          if (!appliedRuleIds.includes(skuRule.id)) {
            appliedRuleIds.push(skuRule.id);
            appliedSummaries.push(`SKU "${item.itemCode || item.description}" → "${skuRule.targetValue}"`);
          }
        }

        const uomRule = uomMap.get(normalizeSourceKey(item.uom));
        if (uomRule && uomRule.targetValue && uomRule.targetValue !== item.uom) {
          nextUom = uomRule.targetValue;
          if (!appliedRuleIds.includes(uomRule.id)) {
            appliedRuleIds.push(uomRule.id);
            appliedSummaries.push(`UOM "${item.uom}" → "${uomRule.targetValue}"`);
          }
        }

        return {
          ...item,
          itemCode: nextCode,
          description: nextDesc,
          uom: nextUom,
        };
      })
    : undefined;

  return {
    mappedOrder: {
      ...suggestedOrder,
      deliveryAddress: nextDeliveryAddress,
      ...(nextLineItems ? { lineItems: nextLineItems } : {}),
    },
    appliedRuleIds,
    appliedSummaries,
  };
}

/**
 * Detects staff corrections between raw AI-extracted values and the final human-verified
 * Sales Order, returning new or updated LearnedMappingRule entries for SKU, UOM, and ship-to.
 */
export function extractMappingCorrections(
  rawSuggested: Partial<SalesOrder> | undefined,
  finalOrder: SalesOrder,
  existingRules: LearnedMappingRule[],
  learnedBy: string
): LearnedMappingRule[] {
  if (!rawSuggested) return [];
  const clientCompany = (finalOrder.clientCompany || finalOrder.clientName || '').trim();
  const clientCompanyKey = normalizeCompanyKey(clientCompany);
  if (!clientCompanyKey) return [];

  const nowIso = new Date().toISOString();
  const discovered: LearnedMappingRule[] = [];
  const existingById = new Map(existingRules.map((r) => [r.id, r]));

  const pushRule = (
    ruleType: MappingRuleType,
    sourceValue: string,
    targetValue: string,
    targetDescription?: string
  ) => {
    const cleanSource = sourceValue.trim();
    const cleanTarget = targetValue.trim();
    if (!cleanSource || !cleanTarget) return;
    if (normalizeSourceKey(cleanSource) === normalizeSourceKey(cleanTarget)) return;

    const id = buildMappingRuleId(clientCompany, ruleType, cleanSource);
    const prev = existingById.get(id);
    if (
      prev &&
      prev.targetValue === cleanTarget &&
      (prev.targetDescription || '') === (targetDescription || '')
    ) {
      return;
    }

    if (!discovered.some((r) => r.id === id)) {
      discovered.push({
        id,
        clientCompany: clientCompany.slice(0, 200),
        clientCompanyKey,
        ruleType,
        sourceValue: cleanSource.slice(0, 300),
        targetValue: cleanTarget.slice(0, 300),
        targetDescription: targetDescription?.trim().slice(0, 300) || undefined,
        timesApplied: prev ? prev.timesApplied : 0,
        learnedBy: learnedBy.slice(0, 120),
        createdAt: prev?.createdAt || nowIso,
        updatedAt: nowIso,
      });
    }
  };

  // 1. Ship-To delivery address correction
  if (
    rawSuggested.deliveryAddress &&
    finalOrder.deliveryAddress &&
    normalizeSourceKey(rawSuggested.deliveryAddress) !==
      normalizeSourceKey(finalOrder.deliveryAddress)
  ) {
    pushRule('ship_to', rawSuggested.deliveryAddress, finalOrder.deliveryAddress);
  }

  // 2. Line-by-line SKU & UOM corrections (matched by line id or positional index)
  const rawItems = Array.isArray(rawSuggested.lineItems) ? rawSuggested.lineItems : [];
  for (let i = 0; i < finalOrder.lineItems.length; i++) {
    const finalItem = finalOrder.lineItems[i];
    const rawItem =
      rawItems.find((r) => r.id && r.id === finalItem.id) || rawItems[i];
    if (!rawItem) continue;

    if (
      rawItem.itemCode &&
      finalItem.itemCode &&
      normalizeSourceKey(rawItem.itemCode) !== normalizeSourceKey(finalItem.itemCode)
    ) {
      pushRule('sku', rawItem.itemCode, finalItem.itemCode, finalItem.description);
    }

    if (
      rawItem.uom &&
      finalItem.uom &&
      normalizeSourceKey(rawItem.uom) !== normalizeSourceKey(finalItem.uom)
    ) {
      pushRule('uom', rawItem.uom, finalItem.uom);
    }
  }

  return discovered;
}
