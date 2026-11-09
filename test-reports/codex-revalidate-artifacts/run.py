import subprocess,json,time,pathlib,os,secrets,math,shlex
D=pathlib.Path(__file__).resolve().parent

def docker(args):
 return subprocess.check_output(['sg','docker','-c','docker '+args],text=True)
def inspect():
 rows=json.loads(docker('inspect '+' '.join(names)))
 return {r['Name'].lstrip('/'):{'restart':r['RestartCount'],'oom':r['State']['OOMKilled'],'running':r['State']['Running']} for r in rows}
def cpu():
 a=list(map(int,pathlib.Path('/proc/stat').read_text().splitlines()[0].split()[1:9]));return sum(a),a[3]+a[4]
def memory():
 m={l.split(':')[0]:int(l.split()[1]) for l in pathlib.Path('/proc/meminfo').read_text().splitlines()};return 100*(1-m['MemAvailable']/m['MemTotal'])
def events():
 s=docker('exec ps_project-fastapi-api-1 cat /sys/fs/cgroup/memory.events');return {k:int(v) for k,v in (l.split() for l in s.splitlines())}
def worker_pids():
 # Only PID/command names, no environment or arguments.
 return docker('top ps_project-fastapi-api-1 -eo pid,comm').splitlines()[1:]
names=docker('ps --format "{{.Names}}"').splitlines();baseline=inspect();base_events=events();base_pids=worker_pids()
(D/'baseline.json').write_text(json.dumps({'containers':baseline,'memory_events':base_events,'pids':base_pids}))
results=[];halt=False
for mode in ['read']:
 if halt:break
 for vus in map(int, os.environ.get("LOAD_VUS", "200,400").split(",")):
  if memory()>85:halt=True;break
  label=f'{mode}-{vus}';out=D/(label+'.json');out.touch();out.chmod(0o666)
  summary=D/(label+'-summary.json');summary.touch();summary.chmod(0o666)
  env=os.environ.copy()
  command=f'docker run --rm --name codex_test_revalidate_k6 --cpus=2 --memory=1g --network host -e MODE={mode} -e VUS={vus} -e RUN={int(time.time())} -v {shlex.quote(str(D))}:/scripts grafana/k6 run --quiet --out json=/scripts/{out.name} --summary-export=/scripts/{summary.name} /scripts/load.js'
  log=open(D/(label+'.log'),'w');p=subprocess.Popen(['sg','docker','-c',command],stdout=log,stderr=log,env=env)
  start=time.monotonic();last=start;prev=cpu();offset=0;pending='';points=[];codes={};reason=None;errors=0;requests=0
  def parse():
   global offset,pending,errors,requests
   with out.open() as f:f.seek(offset);data=f.read();offset=f.tell()
   lines=(pending+data).split('\n');pending=lines.pop();window=[];bad=0;count=0
   for line in lines:
    try:r=json.loads(line)
    except:continue
    if r.get('type')!='Point':continue
    d=r['data'];metric=r['metric']
    if metric=='http_req_duration':window.append(d['value']);points.append(d['value'])
    if metric=='server_errors':bad+=d['value'];count+=1
    if metric=='statuses':
     key=d['tags']['endpoint']+':'+d['tags']['code'];codes[key]=codes.get(key,0)+d['value']
   errors+=bad;requests+=count
   return window,bad,count
  while p.poll() is None:
   time.sleep(max(0,5-(time.monotonic()-last)));last=time.monotonic();cur=cpu();cpu_pct=100*(1-(cur[1]-prev[1])/max(1,cur[0]-prev[0]));prev=cur
   mem=memory();states=inspect();ev=events();pids=worker_pids()
   stats=[json.loads(x) for x in docker('stats --no-stream --format "{{json .}}" '+' '.join(names)).splitlines()]
   window,bad,count=parse();p95=sorted(window)[max(0,math.ceil(len(window)*.95)-1)] if window else 0
   sample={'mode':mode,'vus':vus,'elapsed':round(time.monotonic()-start,1),'cpu':round(cpu_pct,2),'ram':round(mem,2),'p95_ms':p95,'server_error_rate':bad/count if count else 0,'requests':count,'containers':stats,'states':states,'memory_events':ev,'pids':pids}
   with (D/'monitor.jsonl').open('a') as f:f.write(json.dumps(sample)+'\n')
   if cpu_pct>85 or mem>85:reason='CPU/RAM host >85%'
   if p95>2000:reason='p95 cua so 5 giay >2000ms'
   if count and bad/count>.01:reason='5xx/timeout cua so 5 giay >1%'
   if any(s['restart']!=baseline[n]['restart'] or s['oom'] or not s['running'] for n,s in states.items()):reason='container restart/OOM/stopped'
   if ev['oom']>base_events['oom'] or ev['oom_kill']>base_events['oom_kill']:reason='API cgroup OOM'
   if not set(base_pids).issubset(pids):reason='API worker PID changed'
   if reason:
    subprocess.run(['sg','docker','-c','docker kill codex_test_revalidate_k6'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL);halt=True;break
  p.wait();log.close();parse()
  if p.returncode!=0:halt=True;reason=reason or f'k6 exit {p.returncode} (xem log/nguong)'
  result={'mode':mode,'vus':vus,'elapsed':round(time.monotonic()-start,1),'exit':p.returncode,'reason':reason,'p95_ms':sorted(points)[max(0,math.ceil(len(points)*.95)-1)] if points else None,'requests':requests,'server_errors':errors,'statuses':codes}
  results.append(result);(D/'results.json').write_text(json.dumps(results,indent=2));print(json.dumps(result),flush=True)
  if halt:break
print('FINISHED',flush=True)
