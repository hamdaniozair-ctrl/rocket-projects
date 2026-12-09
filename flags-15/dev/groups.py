"""Step 2b: hand-curated groupings, layered on top of the computed similarity.

FAMILIES  - every flag's main design pattern (one each). Used for medium
            difficulty: same family = same kind of layout.
LOOKALIKES - tight sets of flags people genuinely mix up. Used for hard
            difficulty. A flag can be in more than one set.
"""

FAMILY_NAMES = {
    "H": "Horizontal bands",
    "V": "Vertical bands",
    "B": "Hoist band + field",
    "X": "Crosses & saltires",
    "E": "British ensigns",
    "S": "Stripes or field + canton",
    "T": "Hoist triangle / chevron",
    "D": "Diagonals",
    "C": "Emblem on a plain field",
    "O": "Other / unique",
}

FAMILIES = {
    "H": """ao ar am at az bo bw bg bf cv kh cf co cr hr ec eg sv ee sz et ga gm de gh ht hn
            hu in id ir iq il ke kp la lv lb ls ly li lt lu mw mr mu mc mm nr nl ni ne py pl
            ru rw sm rs sl sg sk si es sr sy tj th ug ua uz ve ye""",
    "V": "af dz ad bb be cm ca td ci fr gt gn ie it ml mt mx md mn ng pe pt ro sn vc va",
    "B": "bh by bj gw mg om pk qa tm ae",
    "X": "bi dk dm do fi ge is jm no se ch",
    "E": "au fj nz tv gb",
    "S": "cl gr lr my ws tg to tw us uy",
    "T": "bs km cu cz dj gq er gy jo kw mz ps ph st za ss sd tl vu zw",
    "D": "bt ba bn cg cd mh na pg kn sc sb tz tt",
    "C": "al bd bz br cn cy jp kz kr kg mv fm me ma mk pw lc sa so tn tr vn xk",
    "O": "ag gd ki np pa lk zm",
}

# (label, codes) - near-twins for the hard round.
LOOKALIKES = [
    ("Blue-yellow-red vertical", "td ro ad md"),
    ("Red and white bicolours", "id mc pl sg"),
    ("Green-white-orange/red vertical", "ie ci it mx"),
    ("Red-white-blue horizontal", "nl lu py hr"),
    ("Slavic tricolours", "ru si sk rs"),
    ("Blue ensigns with stars", "au nz fj tv"),
    ("Nordic crosses", "dk no is se fi"),
    ("Stars and stripes", "us lr my"),
    ("Blue-white stripes + canton", "gr uy"),
    ("Disc on a plain field", "jp bd pw"),
    ("White crescent on red", "tr tn"),
    ("Green and white with crescent", "pk dz"),
    ("Blue over red", "ht li"),
    ("Blue-white-red with hoist triangle", "cz ph cu"),
    ("Blue-white-blue Central America", "ar sv ni hn"),
    ("Yellow-blue-red horizontal", "co ec ve"),
    ("Yellow-green-red", "lt mm bo gh et"),
    ("Black-red-green with white", "ke ss mw"),
    ("Red-white-black", "eg iq sy ye"),
    ("Pan-Arab with hoist triangle", "jo ps sd kw ae"),
    ("Serrated maroon/red and white", "bh qa"),
    ("Red-white-red horizontal", "at lv lb"),
    ("Red-white-red vertical", "pe ca"),
    ("Green-yellow-red vertical", "ml gn sn cm"),
    ("Saffron-white-green", "in ne"),
    ("Red-white-green tricolours", "hu tj ir bg"),
    ("Black-red-gold", "de be ug"),
    ("Star on red", "cn vn ma"),
    ("White star(s) on light blue", "so fm"),
    ("Double-headed eagle on red", "al me"),
    ("Blue-red-blue with white emblem", "la kp kh"),
    ("Five stripes red-white-blue", "cr th"),
    ("Green, yellow/white, blue tricolours", "ga sl rw"),
    ("Diagonal black band", "tt kn"),
    ("Quartered red and blue", "pa do"),
    ("Red with blue canton", "tw ws"),
    ("Blue with gold shape and white stars", "xk ba"),
    ("Map on a plain field", "cy xk"),
]


def family_of():
    out = {}
    for fam, codes in FAMILIES.items():
        for c in codes.split():
            assert c not in out, f"{c} in two families"
            out[c] = fam
    return out
