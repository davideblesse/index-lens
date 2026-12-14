"""Approximate MSCI country classification from N-PORT data.

N-PORT reports `invCountry`, which is usually the issuer's *legal domicile*
(Accenture -> IE, Tencent -> KY). MSCI instead classifies mostly by primary
listing. We recover that from the currency each line is traded in, which is
what the ETF actually holds, falling back to the reported country.
"""

from __future__ import annotations

from typing import Literal

Context = Literal["dm", "em"]

# Currencies used by a single index country.
_CURRENCY_COUNTRY: dict[str, str] = {
    # developed
    "JPY": "JP",
    "GBP": "GB",
    "CAD": "CA",
    "CHF": "CH",
    "AUD": "AU",
    "SEK": "SE",
    "DKK": "DK",
    "NOK": "NO",
    "SGD": "SG",
    "NZD": "NZ",
    "ILS": "IL",
    # emerging
    "TWD": "TW",
    "KRW": "KR",
    "INR": "IN",
    "BRL": "BR",
    "ZAR": "ZA",
    "SAR": "SA",
    "MXN": "MX",
    "IDR": "ID",
    "THB": "TH",
    "MYR": "MY",
    "AED": "AE",
    "QAR": "QA",
    "KWD": "KW",
    "PLN": "PL",
    "CLP": "CL",
    "TRY": "TR",
    "PHP": "PH",
    "CNY": "CN",
    "CNH": "CN",
    "PEN": "PE",
    "COP": "CO",
    "EGP": "EG",
    "CZK": "CZ",
    "HUF": "HU",
    "RUB": "RU",
}

# Jurisdictions frequently used as a legal domicile by companies whose
# business and primary listing are elsewhere.
_HAVENS = {
    "IE",
    "BM",
    "JE",
    "GG",
    "IM",
    "KY",
    "VG",
    "PA",
    "CW",
    "BS",
    "LR",
    "MH",
    "LU",
    "NL",
    "GB",
    "CH",
    "PR",
    "UY",
    "GI",
    "MU",
}

_EUROZONE = {
    "AT",
    "BE",
    "CY",
    "DE",
    "EE",
    "ES",
    "FI",
    "FR",
    "GR",
    "HR",
    "IE",
    "IT",
    "LT",
    "LU",
    "LV",
    "MT",
    "NL",
    "PT",
    "SI",
    "SK",
}


# Known exceptions that no generic rule gets right, keyed by ISIN.
_ISIN_OVERRIDES: dict[str, str] = {
    "US84265V1052": "PE",  # Southern Copper: US-domiciled, MSCI Peru
    "NL0011585146": "IT",  # Ferrari: Dutch holding, Milan-listed
    "NL0012059018": "IT",  # Exor: Dutch holding, Italian group
    "NL0000235190": "FR",  # Airbus: Dutch SE, Paris primary listing
    # Latin American companies listed in New York with an offshore domicile
    # (the EM rule below would otherwise take them for Chinese ADRs).
    "KYG6683N1034": "BR",  # Nu Holdings (Nubank)
    "KYG982391099": "BR",  # XP Inc.
    "KYG851581069": "BR",  # StoneCo
    "KYG687071012": "BR",  # PagSeguro Digital
    "BMG2519Y1084": "PE",  # Credicorp
    "KYG4R20B1074": "BR",  # Inter & Co
    "NL0015002J37": "BR",  # JBS N.V. (Dutch holding, Brazilian group)
    "VGG069731120": "BR",  # Aura Minerals
    "LU0974299876": "AR",  # Globant
    # Russian companies held through offshore holdings (MSCI Russia until 2022).
    "US69269L1044": "RU",  # Ozon Holdings (Cyprus)
    "US87238U2033": "RU",  # TCS Group (Cyprus)
    "US98387E2054": "RU",  # X5 Retail Group (Netherlands)
    "US5603172082": "RU",  # VK / Mail.ru (BVI)
    "JE00B6T5S470": "RU",  # Polymetal (Jersey)
    "US44842L1035": "CN",  # HUTCHMED (Hong Kong-domiciled, Chinese business)
    # USD-quoted Bermuda holdings of the Jardine group: MSCI Hong Kong, as
    # the old iShares schedules list them.
    "BMG507361001": "HK",  # Jardine Matheson
    "BMG4587L1090": "HK",  # Hongkong Land
    "BMG507641022": "HK",  # Jardine Strategic
}


def classify(
    inv_country: str | None,
    currency: str | None,
    context: Context,
    isin: str | None = None,
) -> str:
    """Best-effort MSCI-style country (ISO alpha-2) for one holding line.

    `context` says whether the line comes from a developed-markets or an
    emerging-markets portfolio, which disambiguates Hong Kong vs China.
    """
    if isin and isin in _ISIN_OVERRIDES:
        return _ISIN_OVERRIDES[isin]
    cc = (inv_country or "").upper() or "XX"
    cur = (currency or "").upper()

    if cur == "HKD":
        # In an EM portfolio HK-listed lines are Chinese companies (MSCI China);
        # in a DM portfolio they are MSCI Hong Kong.
        return "CN" if context == "em" else "HK"
    if cur in _CURRENCY_COUNTRY:
        return _CURRENCY_COUNTRY[cur]
    if cur == "USD":
        if cc in _HAVENS or cc == "XX":
            # US-listed, offshore-domiciled. In EM these are mostly Chinese ADRs.
            return "CN" if context == "em" else "US"
        return cc
    if cur == "EUR":
        # In EM the only euro market is Greece (e.g. Allwyn, domiciled elsewhere).
        if context == "em":
            return "GR"
        # Non-eurozone issuers trading in EUR are almost always Amsterdam-listed.
        return cc if cc in _EUROZONE else "NL"
    return cc
