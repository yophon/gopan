// tau's coding tools (P68, D68): read, write, edit, apply_patch, grep, find, ls, bash, powershell
// and task_stop over the kernel's capability interfaces (FileSystem, Shell, BackgroundShell,
// ImageProcessor). The kernel runs whatever tools a host gives it and knows none of these by name;
// hosts take the whole set with createCodingTools or one tool at a time with its factory. P77a: the
// extension that shrinks the images any tool result carries (createToolResultImages).
// Pure ES: runs wherever the kernel runs.
export { applyChunks, applyPatch, PatchApplyError, PatchParseError, parsePatch, patchTargets, seekSequence, } from "./apply-patch.js";
export { applyEdits, BASH_STRUCTURED_OUTPUT_MAX_BYTES, backgroundMovedText, backgroundStartedText, cleanReadPath, createApplyPatchTool, createBashTool, createCodingTools, createEditTool, createPowerShellTool, createReadTool, createTaskStopTool, createWriteTool, imageMimeType, limitOutputBytes, mutationQueueKey, NON_VISION_IMAGE_NOTE, } from "./coding-tools.js";
export { editDiff } from "./edit-diff.js";
export { createFindTool, createGrepTool, createLsTool, globMatcher, globToRegExp, parseGitignore, } from "./search-tools.js";
// P77a: tool results' images, shrunk before they are logged (moved from the kernel)
export { createToolResultImages, normalizeToolResultImages } from "./tool-result-images.js";
