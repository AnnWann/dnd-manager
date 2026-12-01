export type CalendarMonth={name:string;days:number}
export type CalendarEvent={id:string;title:string;minute:number;notes:string;status:"scheduled"|"resolved"|"cancelled";referenceId?:string}
export type CampaignCalendar={epochYear:number;months:CalendarMonth[];weekdays:string[];currentMinute:number;events:CalendarEvent[]}
export const MAX_CALENDAR_MINUTE=1000000000000
export function defaultCampaignCalendar():CampaignCalendar{
 return {epochYear:1,months:Array.from({length:12},(_,i)=>({name:"Mês "+(i+1),days:30})),weekdays:["Primeiro dia","Segundo dia","Terceiro dia","Quarto dia","Quinto dia","Sexto dia","Sétimo dia"],currentMinute:480,events:[]}
}
export function parseCampaignCalendar(raw:unknown):CampaignCalendar|null{
 if(!raw||typeof raw!=="object")return null
 const c=raw as Record<string,unknown>
 const integer=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max
 const name=(v:unknown,max:number):v is string=>typeof v==="string"&&!!v.trim()&&v.length<=max
 if(!integer(c.epochYear,-1000000,1000000)||!integer(c.currentMinute,0,MAX_CALENDAR_MINUTE)||!Array.isArray(c.months)||c.months.length<1||c.months.length>24||!Array.isArray(c.weekdays)||c.weekdays.length<1||c.weekdays.length>20||!Array.isArray(c.events)||c.events.length>300)return null
 const months:CalendarMonth[]=[],weekdays:string[]=[],events:CalendarEvent[]=[]
 for(const m of c.months){if(!m||!name(m.name,80)||!integer(m.days,1,365))return null;months.push({name:m.name.trim(),days:m.days})}
 for(const w of c.weekdays){if(!name(w,80))return null;weekdays.push(w.trim())}
 const ids=new Set<string>()
 for(const e of c.events){
  if(!e||!name(e.id,100)||ids.has(e.id)||!name(e.title,200)||!integer(e.minute,0,MAX_CALENDAR_MINUTE)||typeof e.notes!=="string"||e.notes.length>10000||!["scheduled","resolved","cancelled"].includes(e.status)||(e.referenceId!==undefined&&!name(e.referenceId,100)))return null
  ids.add(e.id);events.push({id:e.id,title:e.title.trim(),minute:e.minute,notes:e.notes,status:e.status,...(e.referenceId?{referenceId:e.referenceId}:{})})
 }
 return {epochYear:c.epochYear,months,weekdays,currentMinute:c.currentMinute,events}
}
export function calendarDate(calendar:CampaignCalendar,minute=calendar.currentMinute){
 const absoluteDay=Math.floor(minute/1440),daysPerYear=calendar.months.reduce((sum,m)=>sum+m.days,0)
 const year=calendar.epochYear+Math.floor(absoluteDay/daysPerYear)
 let day=absoluteDay%daysPerYear,month=0
 while(month<calendar.months.length-1&&day>=calendar.months[month].days){day-=calendar.months[month].days;month++}
 return {year,month,day:day+1,weekday:calendar.weekdays[absoluteDay%calendar.weekdays.length],hour:Math.floor(minute%1440/60),minute:minute%60}
}
export function formatCalendarDate(calendar:CampaignCalendar,minute=calendar.currentMinute){
 const d=calendarDate(calendar,minute)
 return d.day+" de "+calendar.months[d.month].name+", ano "+d.year+" · "+d.weekday+" · "+String(d.hour).padStart(2,"0")+":"+String(d.minute).padStart(2,"0")
}
export function calendarMinute(calendar:CampaignCalendar,year:number,month:number,day:number,hour:number,minute:number):number|null{
 if(![year,month,day,hour,minute].every(Number.isSafeInteger)||year<calendar.epochYear||month<0||month>=calendar.months.length||day<1||day>calendar.months[month].days||hour<0||hour>23||minute<0||minute>59)return null
 const value=((year-calendar.epochYear)*calendar.months.reduce((n,m)=>n+m.days,0)+calendar.months.slice(0,month).reduce((n,m)=>n+m.days,0)+day-1)*1440+hour*60+minute
 return Number.isSafeInteger(value)&&value<=MAX_CALENDAR_MINUTE?value:null
}
export function dueCalendarEvents(calendar:CampaignCalendar){return calendar.events.filter(e=>e.status==="scheduled"&&e.minute<=calendar.currentMinute).sort((a,b)=>a.minute-b.minute)}
export function advanceCalendar(calendar:CampaignCalendar,minutes:number){
 if(!Number.isSafeInteger(minutes)||minutes<1||minutes>5256000||calendar.currentMinute+minutes>MAX_CALENDAR_MINUTE)throw new Error("Avanço de tempo inválido.")
 const next={...calendar,currentMinute:calendar.currentMinute+minutes}
 return {calendar:next,crossed:next.events.filter(e=>e.status==="scheduled"&&e.minute>calendar.currentMinute&&e.minute<=next.currentMinute).sort((a,b)=>a.minute-b.minute)}
}
