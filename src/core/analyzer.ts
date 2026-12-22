/** Runs detection and categorization over a single source file. */

import { Annotation, Categorizer, extractAnnotations } from './categories';
import { LanguageSyntax } from './languages';
import { CommentToken, detectComments } from './lexer';

export interface FileAnalysis {
  /** Inkmark language id, see `LanguageSyntax.id`. */
  language: string;
  comments: CommentToken[];
  annotations: Annotation[];
}

export function analyzeText(text: string, syntax: LanguageSyntax, categorizer: Categorizer): FileAnalysis {
  const comments = detectComments(text, syntax);
  return {
    language: syntax.id,
    comments,
    annotations: extractAnnotations(comments, categorizer),
  };
}
