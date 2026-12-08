const APP_ORIGIN = "https://isaqueandradevocal-source.github.io";
const corsHeaders = {"Access-Control-Allow-Origin":APP_ORIGIN,"Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type","Content-Type":"application/json; charset=utf-8","Vary":"Origin"};
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:corsHeaders});}
export default {async fetch(request,env){
 const origin=request.headers.get("Origin");
 if(origin&&origin!==APP_ORIGIN)return new Response("Origem não autorizada.",{status:403});
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:corsHeaders});
 if(request.method==="GET")return json({status:"online",app:"LYUBI 2",assistant:"Gemini",deployment:"LYUBI2-Gemini-v1"});
 if(request.method!=="POST")return json({error:"Método não permitido."},405);
 if(!env.GEMINI_API_KEY)return json({error:"Chave da IA não configurada no Worker."},500);
 try{
  const body=await request.json(),message=String(body.message||"").trim();
  if(!message)return json({error:"Escreva ou dite uma mensagem."},400);
  if(message.length>10000)return json({error:"Mensagem muito longa."},400);
  const history=Array.isArray(body.history)?body.history.slice(-10).map(item=>({role:item.role==="model"?"model":"user",parts:[{text:String(item.text||"").slice(0,4000)}]})).filter(item=>item.parts[0].text):[];
  const localTime=String(body.localTime||"").slice(0,100),timezone=String(body.timezone||"").slice(0,80);
  const instructions="Você é a assistente pessoal executiva do LYUBI 2. Converse em português brasileiro. Horário local EXATO informado pelo aparelho: "+localTime+". Fuso horário: "+timezone+". REGRA PRINCIPAL DE PLANEJAMENTO: sempre que o usuário informar um horário limite ou de saída (ex.: fico no trabalho até 18:00), calcule primeiro os minutos disponíveis entre o horário local atual acima e esse limite, considerando corretamente se o limite é hoje ou outro dia. Não use o horário em que a mensagem foi escrita se ele divergir do horário atual informado pelo aparelho. Diga claramente quantas horas e minutos há disponíveis. Distribua TODAS as tarefas solicitadas dentro desse intervalo, estimando durações realistas conforme prioridade, complexidade e contexto; inclua pequenas pausas e uma margem final de 5 a 10 minutos quando possível. A soma das durações deve caber no tempo disponível e a última atividade deve terminar até o limite informado; nunca crie horários depois do limite. Se não couber tudo, priorize o essencial e explique o que ficará para depois, sem comprimir durações de forma irrealista. Gere horários consecutivos e coerentes: startTime e endTime HH:MM, e durationMinutes deve corresponder à diferença entre eles. O cronômetro regressivo do app usa durationMinutes da tarefa ativa, portanto essa duração deve representar o tempo reservado para executá-la. Se houver horário limite mas faltar o horário atual ou a data/hora for ambígua, faça uma pergunta objetiva e retorne tasks vazio. Se o usuário não disser horário limite, pergunte até que horas ele tem disponível quando isso for necessário para organizar o dia; caso contrário, faça um plano flexível. Não invente compromissos ou horários. Respeite pausas, refeições, família, deslocamentos e descanso. Se o usuário pedir ajustes, recalcule a programação inteira com base no horário atual atualizado, preservando tarefas ainda pendentes quando forem mencionadas no histórico. Nunca afirme que salvou: o usuário precisa confirmar no app. Responda SOMENTE JSON válido no formato {reply:string,tasks:[{title:string,durationMinutes:number,startTime:string,endTime:string}]}. Em conversa sem programação, tasks deve ser [].";
  const requestBody=JSON.stringify({systemInstruction:{parts:[{text:instructions}]},contents:history.concat([{role:"user",parts:[{text:message}]}]),generationConfig:{temperature:0.4,maxOutputTokens:2200,responseMimeType:"application/json"}});
  let upstream,result,usedModel="";
  const models=["gemini-3.5-flash-lite","gemini-3.5-flash","gemini-3.6-flash"];
  for(const model of models){
   usedModel=model;
   for(let attempt=0;attempt<2;attempt++){
    upstream=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent",{method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":env.GEMINI_API_KEY},body:requestBody});
    result=await upstream.json();
    if(upstream.ok)break;
    if(![408,429,500,502,503,504].includes(upstream.status))break;
    if(attempt===0){
     const delay=700+Math.floor(Math.random()*500);
     console.warn("Gemini indisponível no modelo",model,"HTTP",upstream.status,"nova tentativa em",delay,"ms");
     await new Promise(resolve=>setTimeout(resolve,delay));
    }
   }
   if(upstream.ok)break;
   if(![408,429,500,502,503,504].includes(upstream.status))break;
   console.warn("Alternando modelo Gemini após falha",model,"HTTP",upstream.status);
  }
  if(!upstream.ok){const detail=String(result&&result.error&&result.error.message||result&&result.error&&result.error.status||"Sem detalhes retornados pelo Google").slice(0,500);console.error("Gemini API error",usedModel,upstream.status,result);return json({error:"A IA está indisponível nos modelos testados (HTTP "+upstream.status+").",details:detail,model:usedModel},502);}
  const raw=result.candidates&&result.candidates[0]&&result.candidates[0].content&&result.candidates[0].content.parts.map(p=>p.text||"").join("").trim();
  if(!raw)return json({error:"A IA retornou uma resposta vazia."},502);
  let parsed;try{parsed=JSON.parse(raw);}catch(e){return json({error:"A IA respondeu em formato inesperado. Tente novamente."},502);}
  if(typeof parsed.reply!=="string")parsed.reply="Vamos organizar isso juntos.";
  if(!Array.isArray(parsed.tasks))parsed.tasks=[];
  parsed.tasks=parsed.tasks.slice(0,40).map(t=>({title:String(t.title||"Tarefa").slice(0,120),durationMinutes:Math.max(0,Math.min(1440,Math.round(Number(t.durationMinutes)||0))),startTime:/^([01]\d|2[0-3]):[0-5]\d$/.test(String(t.startTime||""))?String(t.startTime):"",endTime:/^([01]\d|2[0-3]):[0-5]\d$/.test(String(t.endTime||""))?String(t.endTime):""}));
  return json({result:parsed});
 }catch(error){console.error("Worker error",error);return json({error:"Não foi possível processar a mensagem."},500);}
}};
