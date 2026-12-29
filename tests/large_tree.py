#!/usr/bin/env python3
"""Writes a GEDCOM file with an invented family of many cousins. Usage: tests/large_tree.py PEOPLE > file.ged"""
import random
import sys

size = int(sys.argv[1])
rng = random.Random(4)
GIVEN = {"M": "Alban Boris Cyrus Dario Emil Felix Gustav Hugo Ivor Jonas Kasper Leopold Milo Nils Oscar Piet Rufus Silas Tobias Viktor".split(), "F": "Ada Beatrix Clio Dora Elsa Flora Greta Hilda Ingrid Juno Kaia Lena Maud Nina Olga Petra Runa Stella Thea Vera".split()}
SURNAMES = "Applegate Lindqvist Novak Ferreira Haugen Pemberton Kowalski Vandermeer Oakley Sorensen Tremaine Zeller".split()
PLACES = ["Bergen, Norway", "Porto, Portugal", "Dublin, Ireland", "Krakow, Poland", "Ghent, Belgium", "Toronto, Canada"]
people, families = [], []


def add(sex, birth, surname, country):
    people.append({"sex": sex, "birth": birth, "name": f"{rng.choice(GIVEN[sex])} /{surname}/", "place": country if rng.random() < 0.8 else rng.choice(PLACES), "famc": None, "fams": []})
    return len(people) - 1


def marry(first, second, children):
    husband, wife = (first, second) if people[first]["sex"] == "M" else (second, first)
    families.append((husband, wife, children))
    for person in (first, second):
        people[person]["fams"].append(len(families) - 1)
    for child in children:
        people[child]["famc"] = len(families) - 1


def family(person, partner):
    year = max(people[person]["birth"], people[partner]["birth"]) + 22
    surname = people[person if people[person]["sex"] == "M" else partner]["name"].split("/")[1]
    children = [add(rng.choice("MF"), year + 2 * i + rng.randrange(3), surname, people[person]["place"]) for i in range(rng.choice([1, 2, 3, 3, 4, 5, 6]))]
    marry(person, partner, children)
    return children


branches = []
for index in range(4):
    generation = [add("M", 1795 + index, SURNAMES[index], PLACES[index])]
    while len(people) < size * (index + 1) / 4 and people[generation[0]]["birth"] < 1940:
        following = []
        for person in generation:
            if rng.random() < 0.62 or person == generation[0]:
                spouse = add("F" if people[person]["sex"] == "M" else "M", people[person]["birth"] + rng.randrange(-4, 5), rng.choice(SURNAMES[4:]), rng.choice(PLACES))
                following += family(person, spouse)
        generation = following or generation
        if not following:
            break
    branches.append(generation)

# The four branches meet, like the four grandparents of somebody.
def pick(branch, sex):
    candidates = [p for p in range(len(people)) if people[p]["sex"] == sex and not people[p]["fams"] and 1885 < people[p]["birth"] < 1935 and people[p]["name"].endswith(f"/{SURNAMES[branch]}/")]
    return candidates[0] if candidates else add(sex, 1905, SURNAMES[branch], PLACES[branch])


left = family(pick(0, "M"), pick(1, "F"))
right = family(pick(2, "M"), pick(3, "F"))
people[left[0]]["sex"], people[right[0]]["sex"] = "M", "F"
focus = family(left[0], right[0])[0]

print("0 HEAD\n1 SOUR BONSAI-TESTS\n1 GEDC\n2 VERS 5.5.1\n2 FORM LINEAGE-LINKED\n1 CHAR UTF-8")
for number, person in enumerate(people):
    print(f"0 @{'FOCUS' if number == focus else f'P{number}'}@ INDI\n1 NAME {person['name']}\n1 SEX {person['sex']}")
    if rng.random() < 0.92:
        print(f"1 BIRT\n2 DATE {person['birth']}\n2 PLAC {person['place']}")
    if person["birth"] < 1940:
        print(f"1 DEAT\n2 DATE {person['birth'] + rng.randrange(20, 92)}")
    if rng.random() < 0.15:
        print("1 NOTE An invented story.")
    if rng.random() < 0.4 and person["birth"] > 1860:
        print("1 OBJE @M1@")
    if person["famc"] is not None:
        print(f"1 FAMC @F{person['famc']}@")
    for number_of_family in person["fams"]:
        print(f"1 FAMS @F{number_of_family}@")
reference = lambda number: "FOCUS" if number == focus else f"P{number}"
for number, (husband, wife, children) in enumerate(families):
    print(f"0 @F{number}@ FAM\n1 HUSB @{reference(husband)}@\n1 WIFE @{reference(wife)}@")
    for child in children:
        print(f"1 CHIL @{reference(child)}@")
print("0 @M1@ OBJE\n1 FILE nora.jpg\n2 FORM jpg\n2 TITL Invented portrait\n0 TRLR")
