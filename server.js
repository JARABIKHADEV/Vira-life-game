const http=require('http'),fs=require('fs'),path=require('path'),{Pool}=require('pg'),{OAuth2Client}=require('google-auth-library'),crypto=require('crypto');
const CID=process.env.GOOGLE_CLIENT_ID||'',google=new OAuth2Client();
const newCode=()=>Array.from({length:12},()=>'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[crypto.randomInt(31)]).join('');
// หาเซฟของบัญชี Google ถ้ายังไม่มีให้ผูกกับรหัสปัจจุบัน (หรือรหัสใหม่ ถ้ารหัสนั้นเป็นของคนอื่น)
async function link(sub,code){
  const find=()=>db.query('SELECT code FROM users WHERE sub=$1',[sub]);
  let r=await find();if(r.rows[0])return r.rows[0].code;
  await db.query('INSERT INTO users(sub,code) VALUES($1,$2) ON CONFLICT DO NOTHING',[sub,code]);
  r=await find();if(r.rows[0])return r.rows[0].code;
  await db.query('INSERT INTO users(sub,code) VALUES($1,$2) ON CONFLICT DO NOTHING',[sub,newCode()]);
  return (await find()).rows[0].code;
}
const db=new Pool({connectionString:process.env.DATABASE_URL});
db.on('error',e=>console.error(e.message));
function send(res,status,body,type='application/json'){res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'});res.end(body)}
async function handle(req,res){
  if(req.url==='/'||req.url==='/index.html')return send(res,200,fs.readFileSync(path.join(__dirname,'index.html')),'text/html');
  if(req.url==='/privacy')return send(res,200,`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>นโยบายความเป็นส่วนตัว</title><body style="font:16px/1.7 sans-serif;max-width:640px;margin:auto;padding:20px">
<h1>นโยบายความเป็นส่วนตัว: เกมชีวิตกรุงเก่า</h1>
<h2>ข้อมูลที่เก็บ</h2><p>เกมเก็บความคืบหน้าในการเล่นและรหัสเซฟ หากคุณล็อกอินด้วย Google เราเก็บเฉพาะรหัสประจำบัญชี (Google ID) เพื่อจับคู่กับเซฟ โดยไม่บันทึกชื่อ อีเมล รูปโปรไฟล์ หรือรหัสผ่านลงฐานข้อมูล</p>
<h2>การใช้และการเก็บรักษา</h2><p>ใช้ข้อมูลเพื่อบันทึกและโหลดเกมเท่านั้น ไม่ขายและไม่ใช้เพื่อโฆษณา ข้อมูลเก็บบนบริการของ Neon และเว็บทำงานบน Render ส่วนการล็อกอินและฟอนต์ให้บริการโดย Google ผู้ให้บริการเหล่านี้อาจได้รับข้อมูลการเชื่อมต่อ เช่น หมายเลข IP</p>
<h2>ข้อมูลในเครื่องของคุณ</h2><p>เกมใช้ที่เก็บข้อมูลของเบราว์เซอร์ (localStorage) เพื่อจำเซฟและสถานะล็อกอิน</p>
<h2>การลบข้อมูล</h2><p>ติดต่อผู้พัฒนาทางอีเมลที่แสดงบนหน้าจอล็อกอินของ Google เพื่อขอลบเซฟและข้อมูลที่ผูกกับบัญชีของคุณ</p></body></html>`,'text/html');
  if(req.url==='/api/config')return send(res,200,JSON.stringify({clientId:CID}));
  if(req.url==='/api/google'&&req.method==='POST'){
    let b='';for await(const c of req){b+=c;if(b.length>10000)return send(res,413,'{}')}
    const {credential,code}=JSON.parse(b);
    if(!CID||!/^[A-Z2-9]{12}$/.test(code))return send(res,400,'{}');
    let sub;try{sub=(await google.verifyIdToken({idToken:credential,audience:CID})).getPayload().sub}catch(e){return send(res,401,'{}')}
    return send(res,200,JSON.stringify({code:await link(sub,code)}));
  }
  const m=req.url.match(/^\/api\/save\/([A-Z2-9]{12})$/);
  if(!m)return send(res,404,'{}');
  if(req.method==='GET'){
    const r=await db.query('SELECT data,ver FROM saves WHERE code=$1',[m[1]]);
    return r.rows[0]?send(res,200,JSON.stringify(r.rows[0])):send(res,404,'{}');
  }
  if(req.method!=='PUT')return send(res,405,'{}');
  let body='';
  for await(const c of req){body+=c;if(body.length>100000)return send(res,413,'{}')}
  const {ver,data}=JSON.parse(body),json=JSON.stringify(data);
  const r=ver===0
    ?await db.query('INSERT INTO saves(code,data,ver) VALUES($1,$2,1) ON CONFLICT DO NOTHING RETURNING ver',[m[1],json])
    :await db.query('UPDATE saves SET data=$2,ver=ver+1,updated=now() WHERE code=$1 AND ver=$3 RETURNING ver',[m[1],json,ver]);
  return r.rows[0]?send(res,200,JSON.stringify(r.rows[0])):send(res,409,'{}');
}
db.query('CREATE TABLE IF NOT EXISTS saves(code text PRIMARY KEY,data jsonb,ver int NOT NULL,updated timestamptz DEFAULT now())')
.then(()=>db.query('CREATE TABLE IF NOT EXISTS users(sub text PRIMARY KEY,code text UNIQUE NOT NULL)'))
.then(()=>http.createServer((req,res)=>handle(req,res).catch(e=>{console.error(e.message);send(res,500,'{}')})).listen(process.env.PORT||3000))
.catch(e=>{console.error(e.message);process.exit(1)});
