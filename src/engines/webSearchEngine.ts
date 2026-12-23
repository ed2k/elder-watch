export interface WebSearchResult {
  answer: string;
  subject: string;
  sourceName: string;
  sourceUrl?: string;
  paragraphs?: string[];
  city?: string;
}

const FETCH_TIMEOUT_MS = 6500;

async function fetchJson<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 12);
}

function summarizeText(text: string, maxSentences = 2, maxChars = 320): string {
  const sentences = splitSentences(text);
  if (sentences.length === 0) return text.trim().slice(0, maxChars);
  let out = '';
  let count = 0;
  for (const s of sentences) {
    if (count >= maxSentences) break;
    if (out.length > 0 && out.length + s.length + 1 > maxChars) break;
    out = out ? `${out} ${s}` : s;
    count++;
  }
  return out || sentences[0].slice(0, maxChars);
}

const WEATHER_CODE_TEXT: Record<number, string> = {
  0: 'clear skies',
  1: 'mostly clear skies',
  2: 'partly cloudy skies',
  3: 'overcast skies',
  45: 'foggy conditions',
  48: 'freezing fog',
  51: 'light drizzle',
  53: 'moderate drizzle',
  55: 'heavy drizzle',
  61: 'light rain',
  63: 'moderate rain',
  65: 'heavy rain',
  71: 'light snow',
  73: 'moderate snow',
  75: 'heavy snow',
  80: 'light rain showers',
  81: 'rain showers',
  82: 'heavy rain showers',
  95: 'thunderstorms',
};

function describeWeatherCode(code: number): string {
  return WEATHER_CODE_TEXT[code] ?? 'changing weather';
}

export async function searchWeatherOnline(
  cityQuery: string,
  askTomorrow = false
): Promise<WebSearchResult | null> {
  const cleanedCity = cityQuery.replace(/[?.!,]+$/g, '').trim();
  if (!cleanedCity) return null;

  const geo = await fetchJson<{
    results?: Array<{
      name: string;
      admin1?: string;
      country?: string;
      latitude: number;
      longitude: number;
    }>;
  }>(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cleanedCity)}&count=1&language=en&format=json`
  );

  const place = geo?.results?.[0];
  if (!place) return null;

  const forecast = await fetchJson<{
    current?: {
      temperature_2m?: number;
      weather_code?: number;
      wind_speed_10m?: number;
    };
    daily?: {
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
      precipitation_probability_max?: number[];
      weather_code?: number[];
    };
  }>(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&temperature_unit=fahrenheit&timezone=auto&forecast_days=2`
  );

  if (!forecast) return null;

  const placeLabel = place.admin1 ? `${place.name}, ${place.admin1}` : place.name;

  if (askTomorrow && forecast.daily?.temperature_2m_max && forecast.daily.temperature_2m_max.length > 1) {
    const hiF = Math.round(forecast.daily.temperature_2m_max[1]);
    const loF = Math.round(forecast.daily.temperature_2m_min?.[1] ?? hiF - 10);
    const rain = forecast.daily.precipitation_probability_max?.[1] ?? 0;
    const cond = describeWeatherCode(forecast.daily.weather_code?.[1] ?? 0);
    return {
      answer: `Tomorrow in ${placeLabel}: ${cond}, high near ${hiF}°F and low around ${loF}°F${
        rain >= 20 ? `, with about a ${rain}% chance of precipitation` : ''
      }.`,
      subject: `Weather in ${placeLabel}`,
      sourceName: 'Open-Meteo',
      sourceUrl: 'https://open-meteo.com/',
      city: place.name,
    };
  }

  const tempF =
    typeof forecast.current?.temperature_2m === 'number'
      ? Math.round(forecast.current.temperature_2m)
      : null;
  const tempC = tempF !== null ? Math.round(((tempF - 32) * 5) / 9) : null;
  const cond = describeWeatherCode(forecast.current?.weather_code ?? 0);
  const hiF = forecast.daily?.temperature_2m_max?.[0]
    ? Math.round(forecast.daily.temperature_2m_max[0])
    : null;
  const loF = forecast.daily?.temperature_2m_min?.[0]
    ? Math.round(forecast.daily.temperature_2m_min[0])
    : null;
  const rain = forecast.daily?.precipitation_probability_max?.[0] ?? 0;

  const parts: string[] = [];
  if (tempF !== null && tempC !== null) {
    parts.push(`In ${placeLabel}, it is currently ${tempF}°F (${tempC}°C) with ${cond}.`);
  } else {
    parts.push(`In ${placeLabel}, conditions show ${cond}.`);
  }
  if (hiF !== null && loF !== null) {
    parts.push(
      `Today's high is ${hiF}°F and low is ${loF}°F${rain >= 20 ? `, with a ${rain}% chance of rain` : ''}.`
    );
  }

  return {
    answer: parts.join(' '),
    subject: `Weather in ${placeLabel}`,
    sourceName: 'Open-Meteo',
    sourceUrl: 'https://open-meteo.com/',
    city: place.name,
  };
}

export async function searchDictionaryOnline(word: string): Promise<WebSearchResult | null> {
  const cleanWord = word.replace(/[^a-zA-Z-]/g, '').toLowerCase();
  if (!cleanWord) return null;

  const entries = await fetchJson<
    Array<{
      word: string;
      meanings?: Array<{
        partOfSpeech?: string;
        definitions?: Array<{ definition: string; example?: string }>;
      }>;
      sourceUrls?: string[];
    }>
  >(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanWord)}`);

  const first = entries?.[0];
  const meaning = first?.meanings?.[0];
  const def = meaning?.definitions?.[0];
  if (!first || !def?.definition) return null;

  const pos = meaning?.partOfSpeech ? ` (${meaning.partOfSpeech})` : '';
  return {
    answer: `"${first.word}"${pos} means: ${def.definition}`,
    subject: first.word,
    sourceName: 'Dictionary',
    sourceUrl: first.sourceUrls?.[0],
  };
}

function cleanQueryForWikipedia(raw: string): string {
  let q = raw.trim().replace(/[?!.]+$/g, '');
  q = q.replace(
    /^(?:can you |could you |please |hey |hi |ok |okay )*(?:tell me about|tell me|search for|search online for|look up|find out about|find|explain|what is the|what is a|what is an|what is|what are the|what are|what was the|what was|who is the|who is|who was the|who was|where is the|where is|when was the|when was|when did|why is|why do|why does|how does|how do|how to|do you know about|do you know who|do you know what|do you know)\s+/i,
    ''
  );
  return q.trim() || raw.trim();
}

export function findBestMatchingSentence(
  paragraphs: string[],
  question: string
): string | null {
  const stopWords = new Set([
    'the',
    'and',
    'for',
    'that',
    'this',
    'with',
    'from',
    'what',
    'when',
    'where',
    'who',
    'why',
    'how',
    'does',
    'did',
    'was',
    'were',
    'are',
    'his',
    'her',
    'she',
    'they',
    'them',
    'their',
    'about',
    'into',
    'tell',
    'more',
    'please',
    'can',
    'you',
  ]);

  const keywords = question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));

  if (keywords.length === 0) return null;

  // Expand helpful intent synonyms (e.g. "age" / "born", "died", "married")
  const expanded = new Set(keywords);
  if (expanded.has('age') || expanded.has('old')) expanded.add('born');
  if (expanded.has('die') || expanded.has('death')) expanded.add('died');
  if (expanded.has('wife') || expanded.has('husband') || expanded.has('spouse')) {
    expanded.add('married');
  }
  if (expanded.has('movies') || expanded.has('films')) {
    expanded.add('film');
    expanded.add('starred');
  }

  let bestScore = 0;
  let bestSentence: string | null = null;

  for (const para of paragraphs) {
    for (const sentence of splitSentences(para)) {
      const lower = sentence.toLowerCase();
      let score = 0;
      for (const kw of expanded) {
        if (lower.includes(kw)) score += kw.length >= 5 ? 2 : 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestSentence = sentence;
      }
    }
  }

  return bestScore >= 2 ? bestSentence : null;
}

export async function searchWikipediaOnline(
  rawQuery: string,
  questionContext?: string
): Promise<WebSearchResult | null> {
  const cleaned = cleanQueryForWikipedia(rawQuery);
  if (cleaned.length < 2) return null;

  const searchRes = await fetchJson<{
    query?: {
      search?: Array<{ title: string; snippet?: string }>;
    };
  }>(
    `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleaned)}&srlimit=3&utf8=1&format=json&origin=*`
  );

  const topHit = searchRes?.query?.search?.[0];
  if (!topHit?.title) return null;

  const title = topHit.title;

  // Fetch plain-text extract (multiple paragraphs) + canonical URL in one CORS request
  const pageRes = await fetchJson<{
    query?: {
      pages?: Record<
        string,
        {
          title?: string;
          extract?: string;
          fullurl?: string;
        }
      >;
    };
  }>(
    `https://en.wikipedia.org/w/api.php?action=query&prop=extracts|info&inprop=url&explaintext=1&exchars=4200&titles=${encodeURIComponent(title)}&redirects=1&format=json&origin=*`
  );

  const pages = pageRes?.query?.pages;
  const page = pages ? Object.values(pages)[0] : undefined;
  const rawExtract = page?.extract?.trim() ?? '';

  if (!rawExtract) {
    // Fallback to REST summary
    const summaryRes = await fetchJson<{
      title?: string;
      extract?: string;
      content_urls?: { desktop?: { page?: string } };
    }>(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`);

    if (!summaryRes?.extract) return null;
    return {
      answer: summarizeText(summaryRes.extract, 2, 320),
      subject: summaryRes.title || title,
      sourceName: 'Wikipedia',
      sourceUrl: summaryRes.content_urls?.desktop?.page,
      paragraphs: [summaryRes.extract],
    };
  }

  const paragraphs = rawExtract
    .split(/\n+/)
    .map((p) => p.replace(/^=+\s*.*?\s*=+$/, '').trim())
    .filter((p) => p.length > 45);

  const focusedMatch =
    questionContext && paragraphs.length > 1
      ? findBestMatchingSentence(paragraphs, questionContext)
      : null;

  const answer = focusedMatch
    ? focusedMatch
    : summarizeText(paragraphs[0] ?? rawExtract, 2, 320);

  return {
    answer,
    subject: page?.title || title,
    sourceName: 'Wikipedia',
    sourceUrl: page?.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`,
    paragraphs,
  };
}
