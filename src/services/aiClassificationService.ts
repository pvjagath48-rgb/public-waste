import type { AiWasteClassification } from '../types/waste.ts'
import { invokeBackendFunction } from './backendFunctions.ts'

export type AiWasteLabel =
  | 'Plastic'
  | 'Paper'
  | 'Metal'
  | 'Glass'
  | 'Organic'
  | 'Electronic waste'
  | 'Construction waste'
  | 'Other'

function classifyCanonicalLabel(text: string): AiWasteLabel {
  const value = text.toLowerCase()
  if (/electronic|e-waste|ewaste|battery|laptop|phone|monitor/.test(value))
    return 'Electronic waste'
  if (/concrete|brick|rubble|debris|cement|construction|renovation/.test(value))
    return 'Construction waste'
  if (/organic|food|wet|rotting|vegetable|leaf|garden|compost/.test(value))
    return 'Organic'
  if (/glass|jar|shard|window/.test(value)) return 'Glass'
  if (/metal|steel|iron|aluminium|aluminum|tin|can/.test(value)) return 'Metal'
  if (/paper|cardboard|newspaper|carton/.test(value)) return 'Paper'
  if (/plastic|bottle|polythene|wrapper|pet|packaging/.test(value)) return 'Plastic'
  return 'Other'
}

export interface PrioritySuggestionInput {
  wasteType?: string | null
  environmentalRisk?: string | null
  description: string
  hasMappedLocation: boolean
  similarReportCount: number
  complaintAgeHours: number
}

export interface PrioritySuggestion {
  suggestedPriority: 'low' | 'normal' | 'high' | 'urgent'
  score: number
  reasons: string[]
}

export function suggestComplaintPriority(
  input: PrioritySuggestionInput,
): PrioritySuggestion {
  const text =
    `${input.wasteType ?? ''} ${input.environmentalRisk ?? ''} ${input.description}`.toLowerCase()
  let score = 0
  const reasons: string[] = []
  if (/medical|chemical|toxic|battery|hazard|biohazard|electronic/.test(text)) {
    score += 5
    reasons.push('environmental or safety risk')
  }
  if (/overflow|drain|flood|dumping|dead animal|spill|smell/.test(text)) {
    score += 3
    reasons.push('public-health or flooding indicator')
  }
  if (input.similarReportCount >= 3) {
    score += 3
    reasons.push('multiple similar reports nearby')
  } else if (input.similarReportCount > 0) {
    score += 1
    reasons.push('similar report nearby')
  }
  if (!input.hasMappedLocation) reasons.push('mapped location still recommended')
  if (input.complaintAgeHours >= 48) {
    score += 2
    reasons.push('complaint is aging')
  } else if (input.complaintAgeHours >= 24) {
    score += 1
    reasons.push('complaint has been open for over one day')
  }
  const suggestedPriority =
    score >= 7 ? 'urgent' : score >= 4 ? 'high' : score >= 2 ? 'normal' : 'low'
  return { suggestedPriority, score, reasons }
}

function fileToBase64(
  file: File,
): Promise<{ base64: string; mime: 'image/jpeg' | 'image/png' | 'image/webp' } | null> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    return Promise.resolve(null)
  }
  if (file.size > 1_800_000) {
    // Resize / skip oversized raw image payload cleanly; server uses text or smaller image
    return Promise.resolve(null)
  }
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      const idx = result.indexOf(',')
      if (idx === -1) resolve(null)
      else {
        resolve({
          base64: result.slice(idx + 1),
          mime: file.type as 'image/jpeg' | 'image/png' | 'image/webp',
        })
      }
    }
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(file)
  })
}

export function classifyWasteLocally(
  title: string,
  description: string,
  categories: string[],
): AiWasteClassification {
  const combined = `${title} ${description}`.toLowerCase()
  const rules = [
    {
      match: [
        'medical',
        'syringe',
        'needle',
        'hospital',
        'biohazard',
        'bandage',
        'medicine',
      ],
      catHints: ['medical', 'hazard', 'bio'],
      priority: 'urgent' as const,
      tags: ['medical_waste', 'biohazard', 'safety_risk'],
    },
    {
      match: ['industrial', 'chemical', 'acid', 'factory', 'toxic', 'solvent', 'oil'],
      catHints: ['industrial', 'chemical', 'hazard'],
      priority: 'urgent' as const,
      tags: ['industrial_waste', 'hazardous'],
    },
    {
      match: [
        'electronic',
        'laptop',
        'phone',
        'monitor',
        'tv',
        'ewaste',
        'e-waste',
        'battery',
        'appliance',
      ],
      catHints: ['electronic', 'e-waste', 'ewaste'],
      priority: 'high' as const,
      tags: ['e_waste'],
    },
    {
      match: ['overflow', 'bin', 'dustbin', 'container', 'spilling', 'full bin'],
      catHints: ['overflowing', 'bin', 'dustbin'],
      priority: 'high' as const,
      tags: ['overflowing_bin', 'pickup_needed'],
    },
    {
      match: ['drain', 'drainage', 'sewer', 'gutter', 'culvert', 'clogged', 'silt'],
      catHints: ['drain', 'drainage', 'sewer'],
      priority: 'high' as const,
      tags: ['drainage_blockage', 'flood_risk'],
    },
    {
      match: ['illegal', 'dumping', 'vacant plot', 'roadside heap', 'unlawful', 'dumped'],
      catHints: ['illegal', 'dumping'],
      priority: 'high' as const,
      tags: ['illegal_dumping'],
    },
    {
      match: ['concrete', 'brick', 'rubble', 'debris', 'sand', 'cement', 'renovation'],
      catHints: ['construction', 'debris', 'inert'],
      priority: 'normal' as const,
      tags: ['construction_debris'],
    },
    {
      match: ['plastic', 'bottle', 'polythene', 'wrapper', 'pet', 'packaging'],
      catHints: ['plastic', 'recycl', 'dry'],
      priority: 'normal' as const,
      tags: ['plastic_waste', 'recyclable'],
    },
    {
      match: [
        'food',
        'organic',
        'wet',
        'rotting',
        'smell',
        'vegetable',
        'leaf',
        'garden',
      ],
      catHints: ['organic', 'wet', 'food', 'compost'],
      priority: 'high' as const,
      tags: ['organic_waste', 'compostable'],
    },
    {
      match: ['household', 'kitchen', 'domestic', 'home trash', 'sweepings', 'daily'],
      catHints: ['household', 'domestic', 'mixed'],
      priority: 'normal' as const,
      tags: ['household_waste'],
    },
  ]

  let best = rules[rules.length - 1]!
  let maxHits = 0
  for (const rule of rules) {
    const hits = rule.match.filter((word) => combined.includes(word)).length
    if (hits > maxHits) {
      maxHits = hits
      best = rule
    }
  }

  const matchedCategory =
    maxHits > 0
      ? (categories.find((c) => best.catHints.some((h) => c.toLowerCase().includes(h))) ??
        categories.find((c) => c.toLowerCase().includes('other')) ??
        categories[0] ??
        'Other waste')
      : (categories.find((c) => c.toLowerCase().includes('other')) ??
        categories[0] ??
        'Other waste')

  return {
    classificationLabel: classifyCanonicalLabel(combined),
    suggestedCategory: matchedCategory,
    suggestedPriority: maxHits > 0 ? best.priority : 'normal',
    confidence: maxHits > 0 ? Math.min(0.84, 0.52 + maxHits * 0.1) : 0.35,
    tags: maxHits > 0 ? best.tags : ['general_waste'],
    method: 'heuristic_text',
    notes:
      'On-device keyword pre-classifier (deploy classify-waste Edge Function with GEMINI_API_KEY for vision AI).',
  }
}

export async function classifyWasteComplaint(input: {
  title: string
  description: string
  imageFile: File | null
  availableCategories: string[]
}): Promise<AiWasteClassification> {
  try {
    const encoded = input.imageFile ? await fileToBase64(input.imageFile) : null
    return await invokeBackendFunction<AiWasteClassification>('classify-waste', {
      title: input.title,
      description: input.description,
      imageBase64: encoded?.base64 ?? null,
      imageMimeType: encoded?.mime ?? null,
      availableCategories: input.availableCategories,
    })
  } catch {
    return classifyWasteLocally(input.title, input.description, input.availableCategories)
  }
}
