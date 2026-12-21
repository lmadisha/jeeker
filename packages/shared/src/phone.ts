import {
  AsYouType,
  getCountries,
  getCountryCallingCode,
  parseIncompletePhoneNumber,
  parsePhoneNumberFromString,
  type CountryCode,
} from 'libphonenumber-js/min';

import { E164_PATTERN } from './constants';

export const DEFAULT_PHONE_COUNTRY = 'ZA';

export const PHONE_COUNTRIES = getCountries().map((country) => ({
  country,
  dialCode: `+${getCountryCallingCode(country)}`,
}));

export function formatNational(country: CountryCode, input: string): string {
  const digits = parseIncompletePhoneNumber(input);
  if (!digits || digits.startsWith('+')) return new AsYouType().input(digits);

  const national = new AsYouType(country).input(digits);
  if (national !== digits) {
    // Keep backspace working when the formatter closes a partial area code with a bracket.
    return national.replace(/\D+$/, '');
  }

  // Some national formats require a trunk prefix. Group the digits when the caller omits it.
  const prefix = `+${getCountryCallingCode(country)}`;
  const local = new AsYouType().input(prefix + digits).slice(prefix.length).trim();
  return parseIncompletePhoneNumber(local) === digits ? local : national;
}

export function toE164(country: CountryCode, input: string): string | null {
  const phone = parsePhoneNumberFromString(input, { defaultCountry: country, extract: false });
  if (phone?.country !== country || !phone.isPossible() || !E164_PATTERN.test(phone.number)) return null;
  return phone.number;
}

export function detectCountry(input: string): { country: CountryCode; nationalNumber: string } | null {
  if (!input.trimStart().startsWith('+')) return null;
  const formatter = new AsYouType();
  formatter.input(parseIncompletePhoneNumber(input));
  const country = formatter.getCountry();
  if (!country) return null;
  return { country, nationalNumber: formatNational(country, formatter.getNumber()?.formatNational() ?? '') };
}

/** `+27 ••• ••• 1234`: the calling code and the last four digits, nothing else. Staff views use this. */
export function maskPhone(phone: string): string {
  const code = E164_PATTERN.test(phone) ? parsePhoneNumberFromString(phone)?.countryCallingCode : undefined;
  return `${code ? `+${code} ` : ''}••• ••• ${phone.slice(-4)}`;
}

export type PhoneChannel = 'sms' | 'whatsapp';
