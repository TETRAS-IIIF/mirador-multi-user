##
# Cantaloupe delegate script of MMU: optional access control.
#
# IIIF_IMAGE_AUTH (environment of the cantaloupe container):
#
# * anything but "on" (default): every request is allowed at once, as
#   without this script.
# * "on": each image or info.json request needs a token issued by the
#   backend to a logged-in user (GET /media/image-token), passed as
#   `?token=<token>` or `Authorization: Bearer <token>`. The script asks the
#   backend (IIIF_IMAGE_AUTH_URL, on the internal Docker network) whether
#   that token may see that identifier, and caches the answer for
#   IIIF_IMAGE_AUTH_CACHE_SECONDS. No or bad token: 401. Refused, or backend
#   unreachable: 403.
#
# This only protects the image server. Caddy still serves the same files
# publicly: see "Access control" in cantaloupe/README.md.
#
# Cantaloupe creates one instance per request; the cache is shared between
# requests (threads), hence the mutex.
#
require 'net/http'
require 'uri'

class CustomDelegate
  AUTH_ON = ENV.fetch('IIIF_IMAGE_AUTH', '').strip.downcase == 'on'
  AUTH_URL = ENV.fetch('IIIF_IMAGE_AUTH_URL', 'http://backend:3000/internal/media-access')
  INTERNAL_SECRET = ENV.fetch('IIIF_IMAGE_INTERNAL_SECRET', '')
  CACHE_SECONDS = Integer(ENV.fetch('IIIF_IMAGE_AUTH_CACHE_SECONDS', '60')) rescue 60
  CACHE_MAX_ENTRIES = 10_000
  CHALLENGE = 'Bearer realm="mmu-iiif"'.freeze

  @@cache = {}
  @@mutex = Mutex.new

  attr_accessor :context

  ##
  # Called on every request before the image is read. true: allowed; false:
  # 403; a hash with status_code 401 and a challenge: 401.
  #
  def pre_authorize(options = {})
    return true unless AUTH_ON

    identifier = context['identifier']
    # Health check, landing page: no image involved.
    return true if identifier.nil? || identifier.empty?

    token = request_token
    return unauthorized if token.nil? || token.empty?

    case cached_status(identifier, token)
    when 200 then true
    when 401 then unauthorized
    else false
    end
  end

  ##
  # Everything is decided in pre_authorize.
  #
  def authorize(options = {})
    true
  end

  def extra_iiif2_information_response_keys(options = {})
    {}
  end

  def extra_iiif3_information_response_keys(options = {})
    {}
  end

  def deserialize_meta_identifier(meta_identifier); end

  def serialize_meta_identifier(components); end

  def source(options = {}); end

  def azurestoragesource_blob_key(options = {}); end

  def filesystemsource_pathname(options = {}); end

  def httpsource_resource_info(options = {}); end

  def jdbcsource_database_identifier(options = {}); end

  def jdbcsource_last_modified(options = {}); end

  def jdbcsource_media_type(options = {}); end

  def jdbcsource_lookup_sql(options = {}); end

  def s3source_object_info(options = {}); end

  def overlay(options = {}); end

  def redactions(options = {})
    []
  end

  def metadata(options = {}); end

  private

  def unauthorized
    { 'status_code' => 401, 'challenge' => CHALLENGE }
  end

  # Token from `?token=` or `Authorization: Bearer`. The query string is
  # read from `local_uri`: `request_uri` is rebuilt from base_uri without it.
  def request_token
    query = URI.parse(context['local_uri'].to_s).query rescue nil
    if query
      pair = (URI.decode_www_form(query) rescue []).find { |k, _| k == 'token' }
      return pair[1] if pair && !pair[1].empty?
    end
    headers = context['request_headers'] || {}
    auth = headers.find { |k, _| k.to_s.downcase == 'authorization' }&.last.to_s
    match = auth.match(/\ABearer\s+(\S+)\z/i)
    match && match[1]
  end

  def cached_status(identifier, token)
    key = "#{identifier}\u0000#{token}"
    now = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    @@mutex.synchronize do
      entry = @@cache[key]
      return entry[0] if entry && entry[1] > now
    end
    status = ask_backend(identifier, token)
    # Backend errors are not cached, so a restart of the backend is seen.
    if [200, 401, 403, 404].include?(status)
      @@mutex.synchronize do
        @@cache.clear if @@cache.size >= CACHE_MAX_ENTRIES
        @@cache[key] = [status, now + CACHE_SECONDS]
      end
    end
    status
  end

  # HTTP status of the backend's answer; 0 when it cannot be reached.
  def ask_backend(identifier, token)
    uri = URI.parse(AUTH_URL)
    uri.query = URI.encode_www_form(id: identifier)
    request = Net::HTTP::Get.new(uri)
    request['X-Mmu-Internal-Secret'] = INTERNAL_SECRET
    request['X-Mmu-Image-Token'] = token
    response = Net::HTTP.start(uri.host, uri.port,
                               use_ssl: uri.scheme == 'https',
                               open_timeout: 2, read_timeout: 5) do |http|
      http.request(request)
    end
    status = response.code.to_i
    unless [200, 401, 404].include?(status)
      warn "[mmu-auth] access check answered #{status} for #{identifier}"
    end
    status
  rescue StandardError => e
    warn "[mmu-auth] access check failed: #{e.class}: #{e.message}"
    0
  end
end
