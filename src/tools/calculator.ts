import { z } from 'zod';
import type { ToolDefinition } from './types';

const FUNCTIONS: Record<string, { arity: number; fn: (...args: number[]) => number }> = {
  sqrt: { arity: 1, fn: Math.sqrt },
  abs: { arity: 1, fn: Math.abs },
  round: { arity: 1, fn: Math.round },
  floor: { arity: 1, fn: Math.floor },
  ceil: { arity: 1, fn: Math.ceil },
  log: { arity: 1, fn: Math.log },
  log10: { arity: 1, fn: Math.log10 },
  exp: { arity: 1, fn: Math.exp },
  sin: { arity: 1, fn: Math.sin },
  cos: { arity: 1, fn: Math.cos },
  tan: { arity: 1, fn: Math.tan },
  min: { arity: 2, fn: Math.min },
  max: { arity: 2, fn: Math.max },
  pow: { arity: 2, fn: Math.pow },
};

const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };

class ExpressionParser {
  private pos = 0;
  constructor(private readonly input: string) {}

  parse(): number {
    const value = this.parseExpression();
    this.skipSpaces();
    if (this.pos < this.input.length) {
      throw new Error(`Unexpected token at position ${this.pos}: "${this.input.slice(this.pos, this.pos + 8)}"`);
    }
    return value;
  }

  private parseExpression(): number {
    let value = this.parseTerm();
    for (;;) {
      this.skipSpaces();
      const op = this.peek();
      if (op === '+' || op === '-') {
        this.pos += 1;
        const right = this.parseTerm();
        value = op === '+' ? value + right : value - right;
      } else {
        return value;
      }
    }
  }

  private parseTerm(): number {
    let value = this.parseFactor();
    for (;;) {
      this.skipSpaces();
      const op = this.peek();
      if (op === '*' || op === '/' || op === '%') {
        this.pos += 1;
        const right = this.parseFactor();
        if ((op === '/' || op === '%') && right === 0) throw new Error('Division by zero');
        value = op === '*' ? value * right : op === '/' ? value / right : value % right;
      } else {
        return value;
      }
    }
  }

  private parseFactor(): number {
    const base = this.parseUnary();
    this.skipSpaces();
    if (this.peek() === '^') {
      this.pos += 1;
      const exponent = this.parseFactor();
      return Math.pow(base, exponent);
    }
    return base;
  }

  private parseUnary(): number {
    this.skipSpaces();
    const ch = this.peek();
    if (ch === '-' || ch === '+') {
      this.pos += 1;
      const value = this.parseUnary();
      return ch === '-' ? -value : value;
    }
    return this.parsePrimary();
  }

  private parsePrimary(): number {
    this.skipSpaces();
    const ch = this.peek();
    if (ch === undefined) throw new Error('Unexpected end of expression');
    if (ch === '(') {
      this.pos += 1;
      const value = this.parseExpression();
      this.skipSpaces();
      if (this.peek() !== ')') throw new Error('Missing closing parenthesis');
      this.pos += 1;
      return value;
    }
    if (isDigit(ch) || ch === '.') return this.parseNumber();
    if (isAlpha(ch)) return this.parseIdentifier();
    throw new Error(`Unexpected character "${ch}" at position ${this.pos}`);
  }

  private parseNumber(): number {
    const start = this.pos;
    while (this.pos < this.input.length && isDigit(this.input[this.pos])) this.pos += 1;
    if (this.input[this.pos] === '.') {
      this.pos += 1;
      while (this.pos < this.input.length && isDigit(this.input[this.pos])) this.pos += 1;
    }
    if (this.input[this.pos] === 'e' || this.input[this.pos] === 'E') {
      const save = this.pos;
      this.pos += 1;
      if (this.input[this.pos] === '+' || this.input[this.pos] === '-') this.pos += 1;
      let digits = 0;
      while (this.pos < this.input.length && isDigit(this.input[this.pos])) {
        this.pos += 1;
        digits += 1;
      }
      if (!digits) this.pos = save;
    }
    const text = this.input.slice(start, this.pos);
    const value = Number(text);
    if (!Number.isFinite(value)) throw new Error(`Invalid number: ${text}`);
    return value;
  }

  private parseIdentifier(): number {
    const start = this.pos;
    while (this.pos < this.input.length && /[A-Za-z0-9_]/.test(this.input[this.pos])) this.pos += 1;
    const name = this.input.slice(start, this.pos).toLowerCase();
    this.skipSpaces();
    if (this.peek() === '(') {
      if (!(name in FUNCTIONS)) throw new Error(`Unknown function: ${name}`);
      this.pos += 1;
      const args: number[] = [];
      this.skipSpaces();
      if (this.peek() !== ')') {
        args.push(this.parseExpression());
        for (;;) {
          this.skipSpaces();
          if (this.peek() === ',') {
            this.pos += 1;
            args.push(this.parseExpression());
          } else {
            break;
          }
        }
      }
      this.skipSpaces();
      if (this.peek() !== ')') throw new Error(`Missing ")" after ${name}(`);
      this.pos += 1;
      const signature = FUNCTIONS[name];
      if (args.length !== signature.arity) {
        throw new Error(`${name} expects ${signature.arity} argument(s), received ${args.length}`);
      }
      return signature.fn(...args);
    }
    if (name in CONSTANTS) return CONSTANTS[name];
    if (name === 'true' || name === 'false') throw new Error('Booleans are not numbers');
    throw new Error(`Unknown identifier: ${name}`);
  }

  private peek(): string | undefined {
    return this.input[this.pos];
  }

  private skipSpaces(): void {
    while (this.pos < this.input.length && /\s/.test(this.input[this.pos])) this.pos += 1;
  }
}

function isDigit(ch: string | undefined): boolean {
  return ch !== undefined && ch >= '0' && ch <= '9';
}

function isAlpha(ch: string): boolean {
  return /[A-Za-z_]/.test(ch);
}

export function calculate(expression: string): number {
  const input = expression.trim();
  if (!input) throw new Error('Expression is empty');
  if (input.length > 500) throw new Error('Expression is longer than 500 characters');
  const value = new ExpressionParser(input).parse();
  if (!Number.isFinite(value)) throw new Error('Result is not a finite number');
  return value;
}

export function formatNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  const rounded = Number(value.toPrecision(12));
  return String(rounded);
}

const inputSchema = z.object({
  expression: z
    .string()
    .min(1)
    .max(500)
    .describe('Arithmetic expression, e.g. "(1200 * 1.1) / 3 + sqrt(16)". Supports + - * / % ^, parentheses and sqrt/abs/round/floor/ceil/log/log10/exp/sin/cos/tan/min/max/pow, pi and e.'),
});

const outputSchema = z.object({
  expression: z.string(),
  result: z.number(),
  formatted: z.string(),
});

export const calculatorTool: ToolDefinition<z.infer<typeof inputSchema>, z.infer<typeof outputSchema>> = {
  name: 'calculator',
  title: 'Calculator',
  description: 'Evaluate an arithmetic expression safely. Never use eval; this parser supports numbers, constants, parentheses and a fixed function set.',
  inputSchema,
  outputSchema,
  permission: 'read',
  async execute({ expression }) {
    const result = calculate(expression);
    const formatted = formatNumber(result);
    return {
      content: JSON.stringify({ expression, result, formatted }),
      data: { expression, result, formatted },
    };
  },
};
