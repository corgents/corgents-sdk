// packages/parser/src/detectors/TypeDetector.ts
// Infer TypeScript/Zod/JSON-Schema types for parameters

import * as t from '@babel/types';

export interface InferredType {
    type: 'string' | 'number' | 'boolean' | 'object' | 'array' | 'any';
    properties?: Record<string, InferredType>;
    items?: InferredType;
    required?: boolean;
    enum?: unknown[];
}

export class TypeDetector {
    /**
     * Infer the type of a value from its AST node
     */
    static inferFromNode(node: t.Node): InferredType {
        if (t.isStringLiteral(node) || t.isTemplateLiteral(node)) {
            return { type: 'string' };
        }
        if (t.isNumericLiteral(node)) {
            return { type: 'number' };
        }
        if (t.isBooleanLiteral(node)) {
            return { type: 'boolean' };
        }
        if (t.isArrayExpression(node)) {
            const itemType = node.elements.length > 0 && node.elements[0]
                ? TypeDetector.inferFromNode(node.elements[0])
                : { type: 'any' as const };
            return { type: 'array', items: itemType };
        }
        if (t.isObjectExpression(node)) {
            const properties: Record<string, InferredType> = {};
            for (const prop of node.properties) {
                if (t.isObjectProperty(prop) && t.isIdentifier(prop.key)) {
                    properties[prop.key.name] = TypeDetector.inferFromNode(prop.value);
                }
            }
            return { type: 'object', properties };
        }
        return { type: 'any' };
    }

    /**
     * Infer type from a TypeScript type annotation
     */
    static inferFromTypeAnnotation(annotation: t.TSTypeAnnotation | t.TypeAnnotation | null | undefined): InferredType {
        if (!annotation) return { type: 'any' };

        if (annotation.type !== 'TSTypeAnnotation') return { type: 'any' };

        const tsType = annotation.typeAnnotation;
        return TypeDetector.inferFromTSType(tsType);
    }

    /**
     * Infer type from a TS type node
     */
    static inferFromTSType(tsType: t.TSType): InferredType {
        if (t.isTSStringKeyword(tsType)) return { type: 'string' };
        if (t.isTSNumberKeyword(tsType)) return { type: 'number' };
        if (t.isTSBooleanKeyword(tsType)) return { type: 'boolean' };
        if (t.isTSAnyKeyword(tsType)) return { type: 'any' };

        if (t.isTSArrayType(tsType)) {
            return {
                type: 'array',
                items: TypeDetector.inferFromTSType(tsType.elementType),
            };
        }

        if (t.isTSTypeLiteral(tsType)) {
            const properties: Record<string, InferredType> = {};
            for (const member of tsType.members) {
                if (t.isTSPropertySignature(member) && t.isIdentifier(member.key)) {
                    const propType = member.typeAnnotation
                        ? TypeDetector.inferFromTypeAnnotation(member.typeAnnotation)
                        : { type: 'any' as const };
                    propType.required = !member.optional;
                    properties[member.key.name] = propType;
                }
            }
            return { type: 'object', properties };
        }

        if (t.isTSUnionType(tsType)) {
            // Check if it's a union of literals (enum-like)
            const allLiterals = tsType.types.every(
                (type) => t.isTSLiteralType(type)
            );
            if (allLiterals) {
                const enumValues = tsType.types
                    .filter(t.isTSLiteralType)
                    .map((type) => {
                        if (t.isStringLiteral(type.literal)) return type.literal.value;
                        if (t.isNumericLiteral(type.literal)) return type.literal.value;
                        if (t.isBooleanLiteral(type.literal)) return type.literal.value;
                        return undefined;
                    })
                    .filter((v): v is string | number | boolean => v !== undefined);

                return { type: 'string', enum: enumValues };
            }
        }

        return { type: 'any' };
    }

    /**
     * Detect Zod schema usage and extract types
     */
    static inferFromZodCall(node: t.CallExpression): InferredType {
        // z.string() -> string
        // z.number() -> number
        // z.object({...}) -> object
        // z.array(z.string()) -> string[]

        if (!t.isMemberExpression(node.callee)) return { type: 'any' };
        if (!t.isIdentifier(node.callee.property)) return { type: 'any' };

        const method = node.callee.property.name;

        switch (method) {
            case 'string': return { type: 'string' };
            case 'number': return { type: 'number' };
            case 'boolean': return { type: 'boolean' };
            case 'array': {
                const itemArg = node.arguments[0];
                const itemType = t.isCallExpression(itemArg)
                    ? TypeDetector.inferFromZodCall(itemArg)
                    : { type: 'any' as const };
                return { type: 'array', items: itemType };
            }
            case 'object': {
                const objArg = node.arguments[0];
                if (t.isObjectExpression(objArg)) {
                    const properties: Record<string, InferredType> = {};
                    for (const prop of objArg.properties) {
                        if (t.isObjectProperty(prop) && t.isIdentifier(prop.key) && t.isCallExpression(prop.value)) {
                            properties[prop.key.name] = TypeDetector.inferFromZodCall(prop.value);
                        }
                    }
                    return { type: 'object', properties };
                }
                return { type: 'object' };
            }
            case 'enum': {
                const enumArg = node.arguments[0];
                if (t.isArrayExpression(enumArg)) {
                    const values = enumArg.elements
                        .filter((el): el is t.StringLiteral => t.isStringLiteral(el))
                        .map((el) => el.value);
                    return { type: 'string', enum: values };
                }
                return { type: 'string' };
            }
            default:
                return { type: 'any' };
        }
    }
}
