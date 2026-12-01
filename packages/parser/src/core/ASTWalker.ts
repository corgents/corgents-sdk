// packages/parser/src/core/ASTWalker.ts
// Babel-based AST parsing and traversal utilities

import * as babelParser from '@babel/parser';
import traverse from '@babel/traverse';
import type { TraverseOptions } from '@babel/traverse';
import type * as t from '@babel/types';
import { readFileSync } from 'fs';

export interface ParseOptions {
    sourceType?: 'module' | 'script' | 'unambiguous';
    plugins?: babelParser.ParserPlugin[];
}

const DEFAULT_PLUGINS: babelParser.ParserPlugin[] = [
    'typescript',
    'jsx',
    'decorators-legacy',
    'classProperties',
    'classPrivateProperties',
    'classPrivateMethods',
    'optionalChaining',
    'nullishCoalescingOperator',
    'dynamicImport',
];

export class ASTWalker {
    /**
     * Parse a source file into a Babel AST
     */
    static parseFile(filePath: string, options?: ParseOptions): t.File {
        const code = readFileSync(filePath, 'utf-8');
        return ASTWalker.parseCode(code, options);
    }

    /**
     * Parse a source string into a Babel AST
     */
    static parseCode(code: string, options?: ParseOptions): t.File {
        return babelParser.parse(code, {
            sourceType: options?.sourceType ?? 'unambiguous',
            plugins: options?.plugins ?? DEFAULT_PLUGINS,
            errorRecovery: true,
        });
    }

    /**
     * Traverse an AST with the given visitor pattern
     */
    static traverse(ast: t.File, visitors: TraverseOptions): void {
        traverse(ast, visitors);
    }

    /**
     * Parse a file and traverse it in one step
     */
    static parseAndTraverse(
        filePath: string,
        visitors: TraverseOptions,
        options?: ParseOptions
    ): t.File {
        const ast = ASTWalker.parseFile(filePath, options);
        ASTWalker.traverse(ast, visitors);
        return ast;
    }

    /**
     * Extract all import declarations from an AST
     */
    static extractImports(ast: t.File): Map<string, string[]> {
        const imports = new Map<string, string[]>();

        traverse(ast, {
            ImportDeclaration(path) {
                const source = path.node.source.value;
                const specifiers = path.node.specifiers.map((spec) => {
                    if (spec.type === 'ImportDefaultSpecifier') {
                        return `default:${spec.local.name}`;
                    }
                    if (spec.type === 'ImportNamespaceSpecifier') {
                        return `*:${spec.local.name}`;
                    }
                    // ImportSpecifier
                    return spec.local.name;
                });
                imports.set(source, specifiers);
            },
        });

        return imports;
    }

    /**
     * Find all call expressions matching a pattern like `obj.method()`
     */
    static findCallExpressions(
        ast: t.File,
        objectName: string,
        methodName?: string
    ): t.CallExpression[] {
        const results: t.CallExpression[] = [];

        traverse(ast, {
            CallExpression(path) {
                const node = path.node;
                if (node.callee.type !== 'MemberExpression') return;

                const callee = node.callee;
                if (callee.object.type !== 'Identifier') return;
                if (callee.object.name !== objectName) return;

                if (methodName) {
                    if (callee.property.type === 'Identifier' && callee.property.name === methodName) {
                        results.push(node);
                    }
                } else {
                    results.push(node);
                }
            },
        });

        return results;
    }
}
