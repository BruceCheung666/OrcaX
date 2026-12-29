import type {
  BundledSkillInstallResult,
  BundledSkillPlan
} from '../../skills/bundled/bundled-skill-plan'
import type {
  SkillDeletePlan,
  SkillDeleteResult
} from '../../skills/deletion/skill-delete-contract'
import type { LibraryCandidate, LibraryView } from '../../skills/library/skill-library'
import type { AgentSkillShareOperation } from '../../skills/sharing/agent-skill-sharing-contract'

export type SkillRpcResults = {
  'skills.autoUpdateBundledOrca': BundledSkillInstallResult
  'skills.delete': SkillDeleteResult
  'skills.executeBundledOrca': BundledSkillInstallResult
  'skills.libraryList': LibraryView
  'skills.libraryPreview': LibraryCandidate[]
  'skills.planBundledOrca': BundledSkillPlan
  'skills.previewDelete': SkillDeletePlan
  'skills.share': AgentSkillShareOperation
  'skills.uploadChunk': { acknowledgedOffset: number }
}
