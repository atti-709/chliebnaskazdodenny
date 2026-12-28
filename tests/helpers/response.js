/**
 * Response for calling a request handler without a server
 * @returns {{res: Object, response: {statusCode: number|null, headers: Object, body: *}}} `res`
 *   for the handler and what the handler has sent (with lowercase header names)
 */
export function createResponse() {
  const response = { statusCode: null, headers: {}, body: undefined }
  const res = {
    set statusCode(value) {
      response.statusCode = value
    },
    setHeader: (name, value) => (response.headers[name.toLowerCase()] = value),
    end: body => (response.body = body),
    // Added by Vercel
    status: code => {
      response.statusCode = code
      return res
    },
    json: body => (response.body = JSON.parse(JSON.stringify(body))),
  }
  return { res, response }
}
