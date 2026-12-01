// packages/parser/src/extractors/ServiceExtractor.ts
// Discover injectable services, providers, and their relationships

import { readFileSync } from 'fs';
import { glob } from 'glob';
import { ASTWalker } from '../core/ASTWalker.js';
import * as t from '@babel/types';
import traverse from '@babel/traverse';

export interface ServiceInfo {
    name: string;
    file: string;
    type: 'class' | 'function' | 'module';
    methods: string[];
    injectedDeps: string[];
    isInjectable: boolean;
}

export class ServiceExtractor {
    constructor(private projectRoot: string) { }

    /**
     * Discover all service/provider classes in the project
     */
    async extract(): Promise<ServiceInfo[]> {
        const services: ServiceInfo[] = [];

        const files = await glob('src/**/*.{ts,js}', {
            cwd: this.projectRoot,
            absolute: true,
            ignore: ['**/node_modules/**', '**/*.test.*', '**/*.spec.*'],
        });

        for (const file of files) {
            try {
                const fileServices = this.analyzeFile(file);
                services.push(...fileServices);
            } catch {
                // Skip unparseable files
            }
        }

        return services;
    }

    private analyzeFile(filePath: string): ServiceInfo[] {
        const services: ServiceInfo[] = [];
        const code = readFileSync(filePath, 'utf-8');

        // Quick heuristic: skip files unlikely to contain services
        if (!code.includes('class ') && !code.includes('@Injectable') && !code.includes('Service')) {
            return services;
        }

        const ast = ASTWalker.parseCode(code);

        traverse(ast, {
            ClassDeclaration: (path) => {
                const node = path.node;
                if (!node.id) return;

                const className = node.id.name;
                const methods: string[] = [];
                const injectedDeps: string[] = [];
                let isInjectable = false;

                // Check for @Injectable() decorator (NestJS)
                if (node.decorators) {
                    for (const dec of node.decorators) {
                        if (
                            t.isCallExpression(dec.expression) &&
                            t.isIdentifier(dec.expression.callee, { name: 'Injectable' })
                        ) {
                            isInjectable = true;
                        }
                    }
                }

                // Extract methods
                for (const member of node.body.body) {
                    if (t.isClassMethod(member) && t.isIdentifier(member.key)) {
                        if (member.key.name !== 'constructor') {
                            methods.push(member.key.name);
                        }
                    }
                }

                // Extract constructor dependencies
                const constructor = node.body.body.find(
                    (m) => t.isClassMethod(m) && m.kind === 'constructor'
                ) as t.ClassMethod | undefined;

                if (constructor) {
                    for (const param of constructor.params) {
                        if (t.isTSParameterProperty(param)) {
                            const paramId = param.parameter;
                            if (t.isIdentifier(paramId) && paramId.typeAnnotation) {
                                const ta = paramId.typeAnnotation;
                                if (ta.type === 'TSTypeAnnotation' && t.isTSTypeReference(ta.typeAnnotation)) {
                                    if (t.isIdentifier(ta.typeAnnotation.typeName)) {
                                        injectedDeps.push(ta.typeAnnotation.typeName.name);
                                    }
                                }
                            }
                        }
                    }
                }

                // Also consider classes with "Service" in name as services
                if (!isInjectable && className.includes('Service')) {
                    isInjectable = true;
                }

                if (isInjectable || methods.length > 0) {
                    services.push({
                        name: className,
                        file: filePath,
                        type: 'class',
                        methods,
                        injectedDeps,
                        isInjectable,
                    });
                }
            },
        });

        return services;
    }
}
