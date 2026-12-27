import { en } from './en';
import { vi, type TranslationDict } from './vi';
import type { Locale } from '../types';

export function getDict(locale: Locale): TranslationDict {
  return locale === 'en' ? en : vi;
}

export function formatFriendlyDate(date: Date, locale: Locale): string {
  const dict = getDict(locale);
  const dayName = dict.days[date.getDay()];
  const dayNum = date.getDate();
  const monthName = dict.months[date.getMonth()];
  if (locale === 'vi') {
    return `${dayName}, ${dayNum} ${monthName}`;
  }
  return `${dayName}, ${monthName} ${dayNum}`;
}

export { vi, en, type TranslationDict };
