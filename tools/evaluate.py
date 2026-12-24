"""One session per invocation. Evaluate nonoverlapping ground truth intervals against raw phone alerts."""
import csv, sys, json

def compare(truth, detected, seconds):
    if seconds<=0:raise ValueError('Duration must be positive')
    for s,e in truth+detected:
        if not 0<=s<e<=seconds:raise ValueError('Invalid event boundary')
    # One-to-one chronological matching. A second alert for the same episode is an extra.
    available=set(range(len(truth)))
    delays=[]
    extras=0
    for s,e in sorted(detected):
        candidates=[i for i in sorted(available,key=lambda j:truth[j][0]) if min(truth[i][1],e)>max(truth[i][0],s)]
        if candidates:
            i=candidates[0];available.remove(i);delays.append(s-truth[i][0])
        else:extras+=1
    n=len(delays)
    return dict(matched=n,missed=len(available),extra=extras,precision=n/len(detected) if detected else None,
                recall=n/len(truth) if truth else None,extra_per_hour=extras*3600/seconds,
                mean_start_offset_s=sum(delays)/n if n else None)
if __name__=='__main__':
    with open(sys.argv[1],encoding='utf-8-sig') as file:
        truth=[(float(r['start']),float(r['end'])) for r in csv.DictReader(file)]
    with open(sys.argv[2],encoding='utf-8-sig') as file:
        detected=[(float(r['Начало, с']),float(r['Конец, с'])) for r in csv.DictReader(file,delimiter=';') if r.get('Событие', r.get('Действие'))=='Телефон у руки']
    print(json.dumps(compare(truth,detected,float(sys.argv[3])),indent=2))
