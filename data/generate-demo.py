"""Regenerate reproducible synthetic teaching data, without network access."""
import csv
import math
import random
from datetime import date, timedelta
from pathlib import Path

rng = random.Random(20261207)
prices = dict(zip(
    ['OGDC', 'PPL', 'MARI', 'HUBC', 'FFC', 'LUCK', 'ENGROH', 'UBL', 'MCB', 'HBL'],
    [110, 90, 280, 75, 115, 420, 170, 125, 155, 105],
))
with Path(__file__).with_name('demo.csv').open('w', newline='') as file:
    writer = csv.writer(file, lineterminator='\n')
    writer.writerow(['symbol', 'date', 'close', 'volume'])
    day = date(2021, 12, 1)
    while day <= date(2026, 11, 30):
        if day.weekday() < 5:
            market = rng.gauss(0, .008)
            for index, (symbol, previous) in enumerate(prices.items()):
                close = previous * math.exp(.00035 + market + rng.gauss(0, .01 + index * .0005))
                prices[symbol] = close
                writer.writerow([symbol, day, f'{close:.2f}', rng.randint(150000, 9000000)])
        day += timedelta(days=1)
