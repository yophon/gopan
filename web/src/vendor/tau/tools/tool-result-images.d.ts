import { type Extension, type ImageContent, type ImageProcessor, type TextContent } from "@yophon/tau-kernel";
/**
 * Images a tool returned, converted and shrunk (P43, pi normalizeToolResultImages; moved from the
 * kernel unchanged). An image the processor cannot handle is kept, as the tool produced it (pi).
 * Returns the original array when nothing changed.
 */
export declare function normalizeToolResultImages(content: (TextContent | ImageContent)[], images: ImageProcessor): Promise<(TextContent | ImageContent)[]>;
/**
 * Converts and shrinks the images tool results carry before they are logged (P43; P77a: an
 * extension). tool_result, every call: what the result has after the handlers before it (register
 * this after them; a nested call's calling tool gets it). message_end of a toolResult message: images
 * added later, whatever the load order. Without it, results are logged as the tools return them.
 */
export declare function createToolResultImages(images: ImageProcessor): Extension;
