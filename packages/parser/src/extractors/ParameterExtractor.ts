// packages/parser/src/extractors/ParameterExtractor.ts
// Deep-extract parameters from handler bodies, validation schemas, and TS types

import * as t from '@babel/types';
import traverse from '@babel/traverse';
import { ASTWalker } from '../core/ASTWalker.js';
import { TypeDetector } from '../detectors/TypeDetector.js';
import type { RouteParameters, ParameterSchema } from '../types/index.js';

export class ParameterExtractor {
    /**
     * Enhance route parameters with deeper analysis of handler files
     */
    static enrichParameters(
        filePath: string,
        handlerName: string | undefined,
        existingParams: RouteParameters
    ): RouteParameters {
        if (!handlerName) return existingParams;

        try {
            const ast = ASTWalker.parseFile(filePath);
            const enhanced = { ...existingParams };

            // Look for validation schemas (Joi, Yup, Zod)
            ParameterExtractor.extractValidationSchemas(ast, handlerName, enhanced);

            // Look for TypeScript type annotations on handler params
            ParameterExtractor.extractTypeAnnotations(ast, handlerName, enhanced);

            return enhanced;
        } catch {
            return existingParams;
        }
    }

    /**
     * Look for Zod, Joi, or Yup validation schemas associated with a handler
     */
    private static extractValidationSchemas(
        ast: t.File,
        handlerName: string,
        params: RouteParameters
    ): void {
        traverse(ast, {
            VariableDeclarator(path) {
                const node = path.node;
                if (!t.isIdentifier(node.id)) return;

                // Look for patterns like: const createUserSchema = z.object({...})
                const name = node.id.name.toLowerCase();
                if (!name.includes('schema') && !name.includes('validation')) return;

                if (t.isCallExpression(node.init)) {
                    ParameterExtractor.extractZodSchema(node.init, params);
                }
            },
        });
    }

    /**
     * Extract parameter info from Zod schema definitions
     */
    private static extractZodSchema(node: t.CallExpression, params: RouteParameters): void {
        // z.object({ name: z.string(), email: z.string().email() })
        if (!t.isMemberExpression(node.callee)) return;
        if (!t.isIdentifier(node.callee.property, { name: 'object' })) return;

        const objArg = node.arguments[0];
        if (!t.isObjectExpression(objArg)) return;

        for (const prop of objArg.properties) {
            if (!t.isObjectProperty(prop) || !t.isIdentifier(prop.key)) continue;

            const fieldName = prop.key.name;

            if (t.isCallExpression(prop.value)) {
                const inferred = TypeDetector.inferFromZodCall(prop.value);
                params.body![fieldName] = {
                    type: inferred.type,
                    required: !ParameterExtractor.isZodOptional(prop.value),
                };
            }
        }
    }

    /**
     * Check if a Zod chain includes .optional()
     */
    private static isZodOptional(node: t.CallExpression): boolean {
        // Walk the chain: z.string().min(1).optional()
        let current: t.Node = node;

        while (t.isCallExpression(current)) {
            if (t.isMemberExpression(current.callee) && t.isIdentifier(current.callee.property)) {
                if (current.callee.property.name === 'optional') return true;
                if (current.callee.property.name === 'nullable') return true;
            }
            // Walk up the chain
            if (t.isMemberExpression(current.callee)) {
                current = current.callee.object;
            } else {
                break;
            }
        }

        return false;
    }

    /**
     * Extract TypeScript type annotations from handler function parameters
     */
    private static extractTypeAnnotations(
        ast: t.File,
        handlerName: string,
        params: RouteParameters
    ): void {
        traverse(ast, {
            FunctionDeclaration(path) {
                if (!t.isIdentifier(path.node.id, { name: handlerName })) return;
                ParameterExtractor.processTypedParams(path.node.params, params);
            },
            VariableDeclarator(path) {
                if (!t.isIdentifier(path.node.id, { name: handlerName })) return;
                if (t.isArrowFunctionExpression(path.node.init) || t.isFunctionExpression(path.node.init)) {
                    ParameterExtractor.processTypedParams(path.node.init.params, params);
                }
            },
        });
    }

    /**
     * Process typed function parameters (e.g., req: Request<Params, ResBody, ReqBody, Query>)
     */
    private static processTypedParams(
        fnParams: (t.Identifier | t.Pattern | t.RestElement | t.TSParameterProperty)[],
        params: RouteParameters
    ): void {
        for (const param of fnParams) {
            if (!t.isIdentifier(param)) continue;
            if (param.name !== 'req' && param.name !== 'request') continue;

            // Check for Request<Params, ResBody, ReqBody, Query> type annotation
            const annotation = param.typeAnnotation;
            if (!annotation || annotation.type !== 'TSTypeAnnotation') continue;

            const tsType = annotation.typeAnnotation;
            if (!t.isTSTypeReference(tsType)) continue;
            if (!t.isIdentifier(tsType.typeName, { name: 'Request' })) continue;

            const typeParams = tsType.typeParameters?.params;
            if (!typeParams) continue;

            // Request<Params, ResBody, ReqBody, Query>
            if (typeParams[0]) {
                const pathTypes = TypeDetector.inferFromTSType(typeParams[0]);
                if (pathTypes.properties) {
                    for (const [key, value] of Object.entries(pathTypes.properties)) {
                        params.path![key] = { type: value.type, required: true };
                    }
                }
            }

            if (typeParams[2]) {
                const bodyTypes = TypeDetector.inferFromTSType(typeParams[2]);
                if (bodyTypes.properties) {
                    for (const [key, value] of Object.entries(bodyTypes.properties)) {
                        params.body![key] = { type: value.type, required: value.required };
                    }
                }
            }

            if (typeParams[3]) {
                const queryTypes = TypeDetector.inferFromTSType(typeParams[3]);
                if (queryTypes.properties) {
                    for (const [key, value] of Object.entries(queryTypes.properties)) {
                        params.query![key] = { type: value.type, required: false };
                    }
                }
            }
        }
    }
}
