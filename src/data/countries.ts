export interface CountryOption {
  name: string;
  code: string;
  flag: string;
  dialCode: string;
  currencyCode: string;
  currencySymbol: string;
  currencyName: string;
}

export interface CurrencyOption {
  code: string;
  symbol: string;
  name: string;
}

export const COUNTRIES: CountryOption[] = [
  {
    name: "India",
    code: "IN",
    flag: "🇮🇳",
    dialCode: "+91",
    currencyCode: "INR",
    currencySymbol: "₹",
    currencyName: "Indian Rupee",
  },
  {
    name: "United States",
    code: "US",
    flag: "🇺🇸",
    dialCode: "+1",
    currencyCode: "USD",
    currencySymbol: "$",
    currencyName: "US Dollar",
  },
  {
    name: "United Kingdom",
    code: "GB",
    flag: "🇬🇧",
    dialCode: "+44",
    currencyCode: "GBP",
    currencySymbol: "£",
    currencyName: "British Pound",
  },
  {
    name: "United Arab Emirates",
    code: "AE",
    flag: "🇦🇪",
    dialCode: "+971",
    currencyCode: "AED",
    currencySymbol: "د.إ",
    currencyName: "UAE Dirham",
  },
  {
    name: "Japan",
    code: "JP",
    flag: "🇯🇵",
    dialCode: "+81",
    currencyCode: "JPY",
    currencySymbol: "¥",
    currencyName: "Japanese Yen",
  },
  {
    name: "France",
    code: "FR",
    flag: "🇫🇷",
    dialCode: "+33",
    currencyCode: "EUR",
    currencySymbol: "€",
    currencyName: "Euro",
  },
  {
    name: "Italy",
    code: "IT",
    flag: "🇮🇹",
    dialCode: "+39",
    currencyCode: "EUR",
    currencySymbol: "€",
    currencyName: "Euro",
  },
  {
    name: "Portugal",
    code: "PT",
    flag: "🇵🇹",
    dialCode: "+351",
    currencyCode: "EUR",
    currencySymbol: "€",
    currencyName: "Euro",
  },
  {
    name: "Spain",
    code: "ES",
    flag: "🇪🇸",
    dialCode: "+34",
    currencyCode: "EUR",
    currencySymbol: "€",
    currencyName: "Euro",
  },
  {
    name: "Germany",
    code: "DE",
    flag: "🇩🇪",
    dialCode: "+49",
    currencyCode: "EUR",
    currencySymbol: "€",
    currencyName: "Euro",
  },
  {
    name: "Greece",
    code: "GR",
    flag: "🇬🇷",
    dialCode: "+30",
    currencyCode: "EUR",
    currencySymbol: "€",
    currencyName: "Euro",
  },
  {
    name: "Netherlands",
    code: "NL",
    flag: "🇳🇱",
    dialCode: "+31",
    currencyCode: "EUR",
    currencySymbol: "€",
    currencyName: "Euro",
  },
  {
    name: "Switzerland",
    code: "CH",
    flag: "🇨🇭",
    dialCode: "+41",
    currencyCode: "CHF",
    currencySymbol: "CHF",
    currencyName: "Swiss Franc",
  },
  {
    name: "Indonesia",
    code: "ID",
    flag: "🇮🇩",
    dialCode: "+62",
    currencyCode: "IDR",
    currencySymbol: "Rp",
    currencyName: "Indonesian Rupiah",
  },
  {
    name: "Thailand",
    code: "TH",
    flag: "🇹🇭",
    dialCode: "+66",
    currencyCode: "THB",
    currencySymbol: "฿",
    currencyName: "Thai Baht",
  },
  {
    name: "Singapore",
    code: "SG",
    flag: "🇸🇬",
    dialCode: "+65",
    currencyCode: "SGD",
    currencySymbol: "S$",
    currencyName: "Singapore Dollar",
  },
  {
    name: "Australia",
    code: "AU",
    flag: "🇦🇺",
    dialCode: "+61",
    currencyCode: "AUD",
    currencySymbol: "A$",
    currencyName: "Australian Dollar",
  },
  {
    name: "Canada",
    code: "CA",
    flag: "🇨🇦",
    dialCode: "+1",
    currencyCode: "CAD",
    currencySymbol: "C$",
    currencyName: "Canadian Dollar",
  },
  {
    name: "New Zealand",
    code: "NZ",
    flag: "🇳🇿",
    dialCode: "+64",
    currencyCode: "NZD",
    currencySymbol: "NZ$",
    currencyName: "New Zealand Dollar",
  },
  {
    name: "South Korea",
    code: "KR",
    flag: "🇰🇷",
    dialCode: "+82",
    currencyCode: "KRW",
    currencySymbol: "₩",
    currencyName: "South Korean Won",
  },
  {
    name: "Malaysia",
    code: "MY",
    flag: "🇲🇾",
    dialCode: "+60",
    currencyCode: "MYR",
    currencySymbol: "RM",
    currencyName: "Malaysian Ringgit",
  },
  {
    name: "Vietnam",
    code: "VN",
    flag: "🇻🇳",
    dialCode: "+84",
    currencyCode: "VND",
    currencySymbol: "₫",
    currencyName: "Vietnamese Dong",
  },
  {
    name: "Maldives",
    code: "MV",
    flag: "🇲🇻",
    dialCode: "+960",
    currencyCode: "MVR",
    currencySymbol: "Rf",
    currencyName: "Maldivian Rufiyaa",
  },
  {
    name: "Sri Lanka",
    code: "LK",
    flag: "🇱🇰",
    dialCode: "+94",
    currencyCode: "LKR",
    currencySymbol: "Rs",
    currencyName: "Sri Lankan Rupee",
  },
  {
    name: "Nepal",
    code: "NP",
    flag: "🇳🇵",
    dialCode: "+977",
    currencyCode: "NPR",
    currencySymbol: "रू",
    currencyName: "Nepalese Rupee",
  },
];

export const DEFAULT_COUNTRY: CountryOption = COUNTRIES[0]; // India 🇮🇳 -> INR (₹)

export const SUPPORTED_CURRENCIES: CurrencyOption[] = Array.from(
  COUNTRIES.reduce((map, c) => {
    if (!map.has(c.currencyCode)) {
      map.set(c.currencyCode, {
        code: c.currencyCode,
        symbol: c.currencySymbol,
        name: c.currencyName,
      });
    }
    return map;
  }, new Map<string, CurrencyOption>()).values()
);

export function getCountryByName(name: string): CountryOption {
  return (
    COUNTRIES.find((c) => c.name.toLowerCase() === name.trim().toLowerCase()) ??
    DEFAULT_COUNTRY
  );
}

export function getCurrencyByCode(code: string): CurrencyOption {
  return (
    SUPPORTED_CURRENCIES.find(
      (c) => c.code.toLowerCase() === code.trim().toLowerCase()
    ) ?? {
      code: DEFAULT_COUNTRY.currencyCode,
      symbol: DEFAULT_COUNTRY.currencySymbol,
      name: DEFAULT_COUNTRY.currencyName,
    }
  );
}
