export function normalizeDigits(text: string): string {
  return text.replace(
    /[०-९]/g,
    digit => String("०१२३४५६७८९".indexOf(digit))
  );
}

export function normalizeHinglishText(
  message: string
): string {
  let text = normalizeDigits(
    message.normalize("NFKC").toLowerCase()
  );

  const aliases: Array<[RegExp, string]> = [
    [
      /कम\s+तीखा|\bkam\s+(?:teekha|tikha)\b|\b(?:not|less)\s+spicy\b/gu,
      "mild",
    ],
    [/नॉन[\s-]*वेज|मांसाहारी/gu, "nonveg"],
    [/शाकाहारी|\bshakahari\b|वेज/gu, "vegetarian"],
    [/जैन/gu, "jain"],
    [/तीखा|मसालेदार|\b(?:teekha|tikha)\b/gu, "spicy"],

    [
      /मूंगफली|मूँगफली|\b(?:moongfali|mungfali|singdana)\b/gu,
      "peanut",
    ],
    [/दूध|डेयरी|\bdoodh\b/gu, "dairy"],
    [/गेहूं|गेहूँ|ग्लूटेन|\bgehun\b/gu, "gluten"],
    [/अंडा|अंडे|\banda\b/gu, "egg"],
    [/सोया/gu, "soy"],
    [/काजू|बादाम/gu, "tree nuts"],
    [/झींगा|झींगे/gu, "shellfish"],

    [/बिना|\b(?:bina|bagair)\b/gu, "without"],
    [/से\s+एलर्जी/gu, "se allergy"],
    [/नहीं|नही/gu, "nahi"],
    [/मत\s+डालना/gu, "mat dalna"],

    [/रुपये|रुपए|रुपया|\b(?:rupaye|rupay)\b/gu, "rupees"],
    [/मिनट/gu, "minutes"],
    [/के\s+अंदर/gu, "ke andar"],
    [/से\s+कम/gu, "se kam"],
    [/तक/gu, "tak"],

    [/मुझे/gu, "mujhe"],
    [/चाहिए|चाहिये|\bchaahiye\b/gu, "chahiye"],
    [/दिखाओ|दिखाइए/gu, "dikhao"],
    [/कुछ|\bkuch\b/gu, "some"],
    [/खाना|भोजन|\b(?:khana|khaana)\b/gu, "food"],
    [/में/gu, "mein"],
    [/और/gu, "and"],
  ];

  for (const [pattern, replacement] of aliases) {
    text = text.replace(pattern, replacement);
  }

  text = text.replace(
    /(?:₹\s*|(?:rs\.?|inr)\s*)?(\d[\d,]*)\s*(?:rupees?|rs\.?|inr)?\s*(?:ke\s+andar|se\s+kam|tak)\b/g,
    "under $1"
  );

  text = text.replace(
    /\b(peanuts?|tree[ -]?nuts?|dairy|gluten|soy|eggs?|shellfish)\s+(?:se\s+allergy(?:\s+hai)?|nahi|nahin|mat\s+(?:dalna|daalna))\b/g,
    "no $1"
  );

  return text;
}

const hindiNumbers: Record<string, number> = {
  ek: 1,
  do: 2,
  teen: 3,
  char: 4,
  chaar: 4,
  paanch: 5,
  chhe: 6,
  saat: 7,
  aath: 8,
  nau: 9,
  das: 10,
  "एक": 1,
  "दो": 2,
  "तीन": 3,
  "चार": 4,
  "पांच": 5,
  "पाँच": 5,
  "छह": 6,
  "सात": 7,
  "आठ": 8,
  "नौ": 9,
  "दस": 10,
};

export function parseHinglishQuantity(
  message: string
): number | null {
  const text = normalizeDigits(
    message.normalize("NFKC").toLowerCase()
  )
    .trim()
    .replace(/[.!।]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const match = text.match(
    /^(?:(?:isko|ise|isey|इसे|इसको)\s+)?(\d+|ek|do|teen|char|chaar|paanch|chhe|saat|aath|nau|das|एक|दो|तीन|चार|पांच|पाँच|छह|सात|आठ|नौ|दस)\s+(?:kar do|kar dijiye|कर दो|कर दीजिए)$/
  );

  if (!match) return null;

  return /^\d+$/.test(match[1])
    ? Number(match[1])
    : hindiNumbers[match[1]] ?? null;
}
