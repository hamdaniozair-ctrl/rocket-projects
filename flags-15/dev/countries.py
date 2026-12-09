"""The 197 flags used by the game: 193 UN members, 2 UN observer states (Vatican City,
Palestine) and 2 partially recognised states (Kosovo, Taiwan).
Codes are ISO 3166-1 alpha-2 (lower case), names as flagcdn gives them, tidied."""

UN_MEMBERS = """
af al dz ad ao ag ar am au at az bs bh bd bb by be bz bj bt bo ba bw br bn bg bf bi
cv kh cm ca cf td cl cn co km cg cd cr ci hr cu cy cz dk dj dm do ec eg sv gq er ee
sz et fj fi fr ga gm ge de gh gr gd gt gn gw gy ht hn hu is in id ir iq ie il it jm
jp jo kz ke ki kp kr kw kg la lv lb ls lr ly li lt lu mg mw my mv ml mt mh mr mu mx
fm md mc mn me ma mz mm na nr np nl nz ni ne ng mk no om pk pw pa pg py pe ph pl pt
qa ro ru rw kn lc vc ws sm st sa sn rs sc sl sg sk si sb so za ss es lk sd sr se ch
sy tj tz th tl tg to tt tn tr tm tv ug ua ae gb us uy uz vu ve vn ye zm zw
""".split()

OBSERVERS = ["va", "ps"]

# Partially recognised states, added at Ozair's request.
PARTIAL = ["xk", "tw"]

NAME_FIXES = {
    "ci": "Côte d'Ivoire",
    "sz": "Eswatini",
    "va": "Vatican City",
    "cd": "DR Congo",
    "cg": "Republic of the Congo",
}

CODES = UN_MEMBERS + OBSERVERS + PARTIAL
assert len(UN_MEMBERS) == 193, len(UN_MEMBERS)
assert len(set(CODES)) == 197
