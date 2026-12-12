import { Service } from '@shirone-studio/kernel'
import type { Context } from '@shirone-studio/kernel'
import '@shirone-studio/runtime'
import type { LintDiagnostic } from '@shirone-studio/contracts'
import { checkBody, type LintOptions } from './engine'

declare module '@deepseek-ai/cordis' {
  interface Context {
    lint: LintService
  }
}

export class LintService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'lint')
  }

  check(body: string, contentType = 'posts', options: LintOptions = {}): LintDiagnostic[] {
    const settings = this.ctx.settings
    return checkBody(body, contentType, {
      ...options,
      generalRules: options.generalRules ?? (settings?.read('lint', 'generalRules') !== false),
      statementRule: options.statementRule ?? (settings?.read('lint', 'statementRule') !== false),
    })
  }
}
