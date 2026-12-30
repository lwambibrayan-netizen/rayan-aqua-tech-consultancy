const FUNCTIONS:Record<string,(...args:number[])=>number>={
  sin:Math.sin,cos:Math.cos,tan:Math.tan,sqrt:Math.sqrt,abs:Math.abs,log:Math.log,log10:Math.log10,exp:Math.exp,
  min:Math.min,max:Math.max,round:Math.round,floor:Math.floor,ceil:Math.ceil,pow:Math.pow,
};
export function evaluateCadExpression(expression:string):number {
  const tokens=expression.match(/(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[a-zA-Z_][a-zA-Z_0-9]*|[()+\-*/%^,]/gi)??[];
  const compact=expression.replace(/\s+/g,'');
  if(!tokens.length||tokens.join('')!==compact)throw new Error('Calculator accepts numeric expressions, parentheses and supported math functions only.');
  let index=0;
  const peek=()=>tokens[index],take=()=>tokens[index++];
  const expressionValue=():number=>{let value=term();while(peek()==='+'||peek()==='-'){const op=take(),right=term();value=op==='+'?value+right:value-right;}return value;};
  const term=():number=>{let value=power();while(peek()==='*'||peek()==='/'||peek()==='%'){const op=take(),right=power();if((op==='/'||op==='%')&&right===0)throw new Error('Division by zero is not allowed.');value=op==='*'?value*right:op==='/'?value/right:value%right;}return value;};
  const power=():number=>{let value=unary();if(peek()==='^'){take();value=value**power();}return value;};
  const unary=():number=>{if(peek()==='+'){take();return unary();}if(peek()==='-'){take();return -unary();}return primary();};
  const primary=():number=>{
    const token=take();if(token===undefined)throw new Error('Unexpected end of calculator expression.');
    if(token==='('){const value=expressionValue();if(take()!==')')throw new Error('Missing closing parenthesis.');return value;}
    if(/^(?:\d|\.)/.test(token)){const value=Number(token);if(!Number.isFinite(value))throw new Error('Numeric value is outside the supported range.');return value;}
    const name=token.toLowerCase();
    if(name==='pi')return Math.PI;if(name==='e')return Math.E;
    const fn=FUNCTIONS[name];if(!fn)throw new Error('Unknown calculator constant or function: '+token+'.');
    if(take()!=='(')throw new Error('Function '+name+' requires parentheses.');
    const args:number[]=[];
    if(peek()!==')'){args.push(expressionValue());while(peek()===','){take();args.push(expressionValue());}}
    if(take()!==')')throw new Error('Missing closing parenthesis for '+name+'.');
    if((name==='min'||name==='max')?args.length<1: name==='pow'?args.length!==2:args.length!==1)throw new Error('Invalid argument count for '+name+'.');
    const value=fn(...args);if(!Number.isFinite(value))throw new Error('Calculator result is not a finite number.');return value;
  };
  const result=expressionValue();
  if(index!==tokens.length)throw new Error('Unexpected calculator token: '+tokens[index]+'.');
  if(!Number.isFinite(result))throw new Error('Calculator result is not a finite number.');
  return result;
}
