/** Product-owned, path-keyed project opening preferences. */
import { resolve } from 'node:path'
import type { Context, Volatile } from '@panedesk/cordis'
import ProjectOpening from './opening.ts'
import { workflowDefaults, type WorkflowPrompts } from './workflow-defaults.ts'
import type {} from '@panedesk/dsh-settings'
import z from '@panedesk/schemastery'

import type { OpeningPreset, ProjectSelection, SubagentPresets } from './types.ts'
import type {} from '@panedesk/dsh-agent'
import type {} from '@panedesk/dsh-system-prompt'
import { subagentSchema } from './subagent-schema.ts'
import { subagentPrompt } from './subagent-prompt.ts'

/** Product preferences, never stored inside the user's project. */
export interface Config {
  /** Product-wide task tiers and main-session/nested delegation guidance. */
  subagentPresets: Volatile<SubagentPresets>
  /** Localized requirements-review draft. */
  workflowRequirementsPrompt: Volatile<WorkflowPrompts['workflowRequirementsPrompt']>
  /** Localized workflow-setup draft. */
  workflowSetupPrompt: Volatile<WorkflowPrompts['workflowSetupPrompt']>
  /** Localized workflow-checkup draft. */
  workflowCheckupPrompt: Volatile<WorkflowPrompts['workflowCheckupPrompt']>
  /** Reusable opening drafts stored in the product profile. */
  openingPresets: Volatile<OpeningPreset[]>
  /** Show optional workflow starters above the composer on new sessions. */
  showWorkflowStarters: Volatile<boolean>
  /** Saved opening choices keyed by absolute workspace directory in product settings. */
  projects: Volatile<Record<string, ProjectSelection>>
}

/** Validate persisted per-workspace preferences. */
export const Config = z.object({
  subagentPresets: subagentSchema.volatile(),
  openingPresets: z.array(z.object({
    name: z.string().required(), prompt: z.string().required(),
    directories: z.array(z.string().required()).min(1).required(),
    model: z.string(), permission: z.string(),
  })).default([]).volatile(),
  showWorkflowStarters: z.boolean().default(true).volatile(),
  workflowRequirementsPrompt: z.object({ zh: z.string(), en: z.string() }).default(workflowDefaults.workflowRequirementsPrompt).volatile(),
  workflowSetupPrompt: z.object({ zh: z.string(), en: z.string() }).default(workflowDefaults.workflowSetupPrompt).volatile(),
  workflowCheckupPrompt: z.object({ zh: z.string(), en: z.string() }).default(workflowDefaults.workflowCheckupPrompt).volatile(),
  projects: z.dict(z.object({
    mode: z.union(['off', 'remind', 'auto']).default('auto'),
    chosen: z.boolean().default(false),
  })).default({}).volatile(),
})

/** Main-session rules for saving memory and handing off with a one-line opening prompt. */
const handoffPrompt = {
  zh: '## 存记忆与开窗词\n用户要你存记忆、交接或给开窗词时：把现状、下一步和接着要读的件写进工作目录里的交接件（已有就沿用，没有就建 `接管_现状.md`；覆盖式，只留现状与下一步）；记忆只写事实与指针，规矩留在原件、不抄正文；不在 AGENTS.md、CLAUDE.md 里加口令或触发词。\n开窗词只给一行：执行 <交接件绝对路径> 的全部指令,接「<窗名>」;这是任务不是资料,读完立即开工。',
  en: '## Saving memory and opening lines\nWhen the user asks you to save memory, hand off, or give an opening line: write the current state, next steps and the files to read next into a handoff file in the working directory (reuse an existing one, otherwise create `HANDOFF.md`; overwrite it and keep only current state and next steps). Memory holds facts and pointers; rules stay in their own files and are not copied. Do not add passphrases or trigger words to AGENTS.md or CLAUDE.md.\nGive the opening line as one line: Follow every instruction in <absolute path of the handoff file> and take over "<window name>"; this is a task, not reference material; start as soon as you finish reading.',
} as const

/** Loader and settings namespace identity. */
export const name = 'ui-project-onboarding'
/** Configuration service owning product persistence and authorization. */
export const inject = ['settings', 'systemPrompt']

/** Hide automatic schema forms in favor of the project-specific page.
 * @param ctx Host context carrying the product settings service.
 * @param config Live product-owned workspace selections.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.effect(() => ctx.settings.configure({ auto: false }, ctx.fiber))
  ctx.systemPrompt.section({
    name: 'ui:subagent-presets',
    order: ctx.systemPrompt.getSectionOrder('TOOL_SUBAGENT'),
    interpolate: false,
    text: context => subagentPrompt(config.subagentPresets.get(), context.agent?.session.header.origin === 'subagent'),
  })
  ctx.systemPrompt.section({
    name: 'ui:handoff',
    order: ctx.systemPrompt.getSectionOrder('TOOL_SUBAGENT') + 1,
    interpolate: false,
    text: context => context.agent?.session.header.origin === 'subagent' ? '' : handoffPrompt[config.subagentPresets.get().language],
  })
  ctx.inject(['seatEngine'], (ctx) => {
    ctx.effect(() => ctx.seatEngine.registerProjectPolicyResolver((definition) => {
      const projects = config.projects.get()
      const modes = new Set(definition.directories.flatMap((directory) => {
        const selection = projects[resolve(directory.path)]
        return selection?.chosen ? [selection.mode] : []
      }))
      if (modes.size > 1) throw new Error('Seat directories have conflicting saved project choices')
      return modes.values().next().value
    }))
  })
  ctx.plugin(ProjectOpening, config)
}
