// Small HTTP helpers shared by the routes: typed errors, input validation,
// pagination, and the 404 / error middleware.

class HttpError extends Error {
    constructor(status, message, details) {
        super(message);
        this.status = status;
        this.details = details;
    }
}

const badRequest = (message, details) => new HttpError(400, message, details);
const notFound = (what) => new HttpError(404, `${what} not found`);

/**
 * Validates `input` against a small schema and returns only the known fields.
 *   { title: { type: 'string', required: true, max: 120 }, priority: { enum: [...] } }
 * Supported: type string | number | date, required, min/max (length or value), enum.
 */
function validate(input, schema, { partial = false } = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw badRequest('Request body must be a JSON object');
    }
    const errors = {};
    const output = {};

    for (const [field, rule] of Object.entries(schema)) {
        let value = input[field];
        if (typeof value === 'string') value = value.trim();

        if (value === undefined || value === null || value === '') {
            if (rule.required && !partial) errors[field] = 'is required';
            else if (value === null && rule.nullable) output[field] = null;
            continue;
        }

        if (rule.enum && !rule.enum.includes(value)) {
            errors[field] = `must be one of: ${rule.enum.join(', ')}`;
        } else if (rule.type === 'string' && typeof value !== 'string') {
            errors[field] = 'must be a string';
        } else if (rule.type === 'string' && rule.max && value.length > rule.max) {
            errors[field] = `must be at most ${rule.max} characters`;
        } else if (rule.type === 'string' && rule.pattern && !rule.pattern.test(value)) {
            errors[field] = rule.patternMessage || 'has an invalid format';
        } else if (rule.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) {
            errors[field] = 'must be a number';
        } else if (rule.type === 'number' && rule.min !== undefined && value < rule.min) {
            errors[field] = `must be at least ${rule.min}`;
        } else if (rule.type === 'date' && (typeof value !== 'string' || Number.isNaN(Date.parse(value)))) {
            errors[field] = 'must be a date, e.g. 2026-12-31';
        } else {
            output[field] = rule.type === 'date' ? new Date(value).toISOString().slice(0, 10) : value;
        }
    }

    if (Object.keys(errors).length > 0) throw badRequest('Validation failed', errors);
    if (partial && Object.keys(output).length === 0) {
        throw badRequest(`Provide at least one of: ${Object.keys(schema).join(', ')}`);
    }
    return output;
}

/** Reads ?page=&limit= with sane bounds. */
function pagination(query, { defaultLimit = 20, maxLimit = 100 } = {}) {
    const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
    const limit = Math.min(maxLimit, Math.max(1, Number.parseInt(query.limit, 10) || defaultLimit));
    return { page, limit, offset: (page - 1) * limit };
}

function notFoundHandler(req, res) {
    res.status(404).json({ error: `No route for ${req.method} ${req.path}` });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
    if (err.type === 'entity.parse.failed') {
        return res.status(400).json({ error: 'Malformed JSON body' });
    }
    if (err instanceof HttpError) {
        return res.status(err.status).json({ error: err.message, ...(err.details && { details: err.details }) });
    }
    console.error(`[error] ${req.method} ${req.originalUrl}`, err);
    res.status(500).json({ error: 'Internal server error' });
}

module.exports = { HttpError, badRequest, notFound, validate, pagination, notFoundHandler, errorHandler };
