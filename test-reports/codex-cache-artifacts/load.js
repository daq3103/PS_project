import http from 'k6/http';
import {sleep} from 'k6';
import {Rate,Counter} from 'k6/metrics';
const fatal=new Rate('server_errors');const status=new Counter('statuses');
export const options={vus:Number(__ENV.VUS),duration:'120s',thresholds:{'http_req_duration{name:/search}':['p(95)<=2000'],'http_req_duration{name:/tram-cuu-ho}':['p(95)<=2000'],http_req_failed:[{threshold:'rate<=0.01',abortOnFail:true,delayAbortEval:'5s'}],http_req_duration:[{threshold:'p(95)<=2000',abortOnFail:true,delayAbortEval:'5s'}],server_errors:[{threshold:'rate<=0.01',abortOnFail:true,delayAbortEval:'5s'}]},systemTags:['status','method','name','scenario','expected_response']};
const base='http://localhost';
export default function(){
  for(const path of ['/','/shop','/search?q=codex_load_','/tram-cuu-ho','/api/v1/products?limit=20','/api/v1/categories','/api/v1/community/posts']) {
    const r=http.get(base+path,{tags:{name:path.split('?')[0]},timeout:'3s'});
    fatal.add(r.status!==200);status.add(1,{code:String(r.status),endpoint:path.split('?')[0]});
  }
  sleep(1);
}
