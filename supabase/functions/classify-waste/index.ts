import { z } from 'npm:zod@4.6.7'
import { authenticate } from '../_shared/auth.ts'
import { errorResponse, json, preflight, readJson } from '../_shared/http.ts'

const schema = z.object({
  title: z.string().max(160).default(''),
  description: z.string().max(5000).default(''),
  imageBase64: z.string().max(2_800_000).nullable().optional(),
  imageMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).nullable().optional(),
  availableCategories: z.array(z.string().max(100)).max(50).default([]),
})

interface ClassificationResult {
  classificationLabel:
    | 'Plastic'
    | 'Paper'
    | 'Metal'
    | 'Glass'
    | 'Organic'
    | 'Electronic waste'
    | 'Construction waste'
    | 'Other'
  suggestedCategory: string
  suggestedPriority: 'low' | 'normal' | 'high' | 'urgent'
  confidence: number
  tags: string[]
  method: 'gemini_vision' | 'heuristic_text'
  notes: string
}

const keywordRules: Array<{
  categoryKeywords: string[]
  matchWords: string[]
  tags: string[]
  priority: 'low' | 'normal' | 'high' | 'urgent'
}> = [
  {
    categoryKeywords: ['hazard', 'medical', 'bio', 'chemical', 'toxic'],
    matchWords: [
      'medical',
      'syringe',
      'needle',
      'chemical',
      'acid',
      'battery',
      'hospital',
      'biohazard',
      'toxic',
      'dead animal',
    ],
    tags: ['hazardous', 'safety_risk'],
    priority: 'urgent',
  },
  {
    categoryKeywords: ['e-waste', 'electronic', 'ewaste'],
    matchWords: [
      'electronic',
      'laptop',
      'phone',
      'monitor',
      'tv',
      'ewaste',
      'e-waste',
      'pcb',
      'appliance',
    ],
    tags: ['e_waste', 'recyclable_metal'],
    priority: 'high',
  },
  {
    categoryKeywords: ['plastic', 'recycl', 'dry'],
    matchWords: [
      'plastic',
      'bottle',
      'polythene',
      'wrapper',
      'pet',
      'packaging',
      'cardboard',
      'paper',
      'tin',
      'can',
    ],
    tags: ['dry_waste', 'recyclable'],
    priority: 'normal',
  },
  {
    categoryKeywords: ['organic', 'wet', 'food', 'garden', 'compost'],
    matchWords: [
      'food',
      'organic',
      'wet',
      'rotting',
      'smell',
      'kitchen',
      'vegetable',
      'leaf',
      'leaves',
      'garden',
    ],
    tags: ['wet_waste', 'compostable'],
    priority: 'high',
  },
  {
    categoryKeywords: ['construction', 'debris', 'inert', 'rubble'],
    matchWords: [
      'concrete',
      'brick',
      'rubble',
      'debris',
      'sand',
      'cement',
      'renovation',
      'tiles',
    ],
    tags: ['construction_debris', 'heavy_pickup'],
    priority: 'normal',
  },
  {
    categoryKeywords: ['drain', 'sewage', 'overflow', 'bin', 'bulk'],
    matchWords: [
      'overflow',
      'overflowing',
      'drain',
      'blocked',
      'clogged',
      'pile',
      'dump',
      'illegal',
      'street',
    ],
    tags: ['overflow', 'public_spot'],
    priority: 'high',
  },
]

function classifyWithHeuristics(
  title: string,
  description: string,
  categories: string[],
): ClassificationResult {
  const combined = `${title} ${description}`.toLowerCase()
  let bestRule = keywordRules[5]!
  let maxHits = 0
  const matchedTags = new Set<string>()

  for (const rule of keywordRules) {
    const hits = rule.matchWords.filter((word) => combined.includes(word))
    if (hits.length > 0) {
      rule.tags.forEach((t) => matchedTags.add(t))
      if (hits.length > maxHits) {
        maxHits = hits.length
        bestRule = rule
      }
    }
  }

  const matchedCategory =
    categories.find((cat) =>
      bestRule.categoryKeywords.some((kw) => cat.toLowerCase().includes(kw)),
    ) ??
    categories[0] ??
    'General Municipal Waste'

  const classificationLabel =
    /electronic|e-waste|ewaste|battery|laptop|phone|monitor/.test(combined)
      ? 'Electronic waste'
      : /concrete|brick|rubble|debris|cement|construction|renovation/.test(combined)
        ? 'Construction waste'
        : /organic|food|wet|rotting|vegetable|leaf|garden|compost/.test(combined)
          ? 'Organic'
          : /glass|jar|shard|window/.test(combined)
            ? 'Glass'
            : /metal|steel|iron|aluminium|aluminum|tin|can/.test(combined)
              ? 'Metal'
              : /paper|cardboard|newspaper|carton/.test(combined)
                ? 'Paper'
                : /plastic|bottle|polythene|wrapper|pet|packaging/.test(combined)
                  ? 'Plastic'
                  : 'Other'

  const confidence = maxHits === 0 ? 0.35 : Math.min(0.85, 0.52 + maxHits * 0.1)
  return {
    classificationLabel,
    suggestedCategory: matchedCategory,
    suggestedPriority: maxHits > 0 ? bestRule.priority : 'normal',
    confidence: Number(confidence.toFixed(2)),
    tags: matchedTags.size ? [...matchedTags] : ['unclassified_text'],
    method: 'heuristic_text',
    notes:
      maxHits > 0
        ? 'Matched waste keywords locally; configure GEMINI_API_KEY in Edge Function secrets for vision-based image classification.'
        : 'Low keyword confidence; configure GEMINI_API_KEY for vision classification or select category manually.',
  }
}

Deno.serve(async (req) => {
  const cors = preflight(req)
  if (cors) return cors
  try {
    await authenticate(req, ['citizen', 'ward_admin', 'super_admin', 'admin'])
    const input = await readJson(req, schema)
    const geminiKey = Deno.env.get('GEMINI_API_KEY')

    if (geminiKey && input.imageBase64 && input.imageMimeType) {
      const catList = input.availableCategories.length
        ? input.availableCategories.join(', ')
        : 'Organic, Plastic, Hazardous, E-Waste, Construction Debris, Mixed Municipal'
      const prompt = `Classify the public waste shown in this image and description.
Title: ${input.title}
Description: ${input.description}
Available categories: ${catList}
Respond strictly with JSON matching: {"classificationLabel": "Plastic"|"Paper"|"Metal"|"Glass"|"Organic"|"Electronic waste"|"Construction waste"|"Other", "suggestedCategory": string (must pick closest from Available categories), "suggestedPriority": "low"|"normal"|"high"|"urgent", "confidence": number (0..1), "tags": string[], "notes": string}.`

      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: prompt },
                  {
                    inline_data: {
                      mime_type: input.imageMimeType,
                      data: input.imageBase64,
                    },
                  },
                ],
              },
            ],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
          }),
        },
      )

      if (resp.ok) {
        const body = (await resp.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
        }
        const rawText = body.candidates?.[0]?.content?.parts?.[0]?.text
        if (rawText) {
          const parsed = z
            .object({
              suggestedCategory: z.string(),
              classificationLabel: z.enum([
                'Plastic',
                'Paper',
                'Metal',
                'Glass',
                'Organic',
                'Electronic waste',
                'Construction waste',
                'Other',
              ]),
              suggestedPriority: z.enum(['low', 'normal', 'high', 'urgent']),
              confidence: z.number().min(0).max(1),
              tags: z.array(z.string()).max(8),
              notes: z.string().max(300),
            })
            .parse(JSON.parse(rawText))
          return json({
            ...parsed,
            method: 'gemini_vision',
          } satisfies ClassificationResult)
        }
      }
    }

    return json(
      classifyWithHeuristics(input.title, input.description, input.availableCategories),
    )
  } catch (error) {
    return errorResponse(error)
  }
})
