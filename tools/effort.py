"""Aggregate Borg ratings from SWIFTIES v5. No subject records in output."""
import csv
from io import TextIOWrapper
from statistics import median
import sys
from zipfile import ZipFile


with ZipFile(sys.argv[1]) as archive:
    for name in sorted(archive.namelist()):
        if "/Borg_RPE/" not in name or not name.endswith(".csv"):
            continue
        with archive.open(name) as raw:
            rows = list(csv.DictReader(TextIOWrapper(raw, encoding="utf-8-sig")))
        for row in rows[:5]:
            time = row["Time"]
            values = [float(v) for key, v in row.items()
                      if key.startswith("Sub") and v and 6 <= float(v) <= 20]
            print(name.split("/")[-1][:-4], time, len(values), median(values))
