import collections
import json
import math
from pathlib import Path

D = Path(__file__).resolve().parent
samples = [json.loads(line) for line in (D/'monitor.jsonl').read_text().splitlines()]
samples = [x for x in samples if 'host_cpu' in x and x.get('vus') in [100,300,500,1000]]
(D/'monitor-current.jsonl').write_text(''.join(json.dumps(x)+'\n' for x in samples))
resource = {'host_cpu_peak':max(x['host_cpu'] for x in samples), 'host_ram_peak':max(x['host_ram'] for x in samples),'containers':{},'stages':{}}
for x in samples:
    stage = resource['stages'].setdefault(str(x['vus']), {'host_cpu_peak':0,'host_ram_peak':0})
    for metric in ['host_cpu','host_ram']:
        stage[metric+'_peak'] = max(stage[metric+'_peak'], x[metric])
    for c in x['containers']:
        row = resource['containers'].setdefault(c['Name'],{'cpu_peak':0,'ram_mib_peak':0,'ram_limit':'','mem_percent_peak':0})
        row['cpu_peak'] = max(row['cpu_peak'],float(c['CPUPerc'].rstrip('%')))
        value,limit = c['MemUsage'].split(' / ')
        units={'KiB':1/1024,'MiB':1,'GiB':1024,'B':1/(1024*1024)}
        for unit,factor in units.items():
            if value.endswith(unit):
                memory=float(value[:-len(unit)])*factor
                break
        row['ram_mib_peak']=max(row['ram_mib_peak'],memory)
        row['ram_limit']=limit
        row['mem_percent_peak']=max(row['mem_percent_peak'],float(c['MemPerc'].rstrip('%')))
(D/'resource-summary.json').write_text(json.dumps(resource,indent=2))
endpoints = {}
for path in D.glob('load-[0-9]*.jsonl'):
    data=collections.defaultdict(list)
    for line in path.open():
        try: r=json.loads(line)
        except ValueError: continue
        if r.get('type')=='Point' and r.get('metric')=='http_req_duration':
            data[r['data']['tags'].get('name','unknown')].append(r['data']['value'])
    endpoints[path.stem]={name:{'count':len(values),'avg_ms':sum(values)/len(values),'p95_ms':sorted(values)[max(0,math.ceil(len(values)*.95)-1)],'max_ms':max(values)} for name,values in data.items()}
(D/'endpoint-summary.json').write_text(json.dumps(endpoints,indent=2))
print(json.dumps(resource,indent=2))
